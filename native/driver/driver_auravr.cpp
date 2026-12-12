#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d11_1.h>
#include <dxgi1_2.h>
#include <cmath>
#include <cstring>
#include <cstdio>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <thread>
#include <mutex>
#include <unordered_map>

#include "openvr_driver.h"
#include "auravr_ipc.h"
#include "frame_timer.h"
#include "pose_snapshot.h"

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

// Export NvOptimusEnablement so laptop SteamVR / D3D11 picks the discrete GPU when applicable
extern "C" {
    __declspec(dllexport) DWORD NvOptimusEnablement = 0x00000001;
    __declspec(dllexport) int AmdPowerXpressRequestHighPerformance = 1;
}

static void PatchVTableSlot(void* obj, void** customTable, size_t slotCount, size_t slotIndex, void* fn) {
    void*** vptr = reinterpret_cast<void***>(obj);
    void** origTable = *vptr;
    memcpy(customTable, origTable, slotCount * sizeof(void*));
    customTable[slotIndex] = fn;
    *vptr = customTable;
}

// Forward declarations for MSVC ABI sret shims
#include "hand_controller.h"
#include "body_tracker.h"

class AuraHmdDriver;
static vr::DriverPose_t* MSVC_GetPose(void* thisPtr, vr::DriverPose_t* outPose);
static vr::DistortionCoordinates_t* MSVC_ComputeDistortion(void* thisPtr, vr::DistortionCoordinates_t* outDist, vr::EVREye eEye, float fU, float fV);

class AuraHmdDriver : public vr::ITrackedDeviceServerDriver,
                      public vr::IVRDisplayComponent,
                      public vr::IVRVirtualDisplay {
public:
    AuraHmdDriver() {
        // Patch MSVC struct-return vtable slots on both sub-interfaces!
        // ITrackedDeviceServerDriver: 6 methods, GetPose is slot 5
        PatchVTableSlot(static_cast<vr::ITrackedDeviceServerDriver*>(this), m_vtableServer, 6, 5, reinterpret_cast<void*>(&MSVC_GetPose));
        // IVRDisplayComponent: 8 methods, ComputeDistortion is slot 6
        PatchVTableSlot(static_cast<vr::IVRDisplayComponent*>(this), m_vtableDisplay, 8, 6, reinterpret_cast<void*>(&MSVC_ComputeDistortion));
    }

    ~AuraHmdDriver() {
        Deactivate();
    }

    vr::EVRInitError Activate(uint32_t unObjectId) override {
        m_unObjectId = unObjectId;
        m_ulPropertyContainer = vr::VRProperties()->TrackedDeviceToPropertyContainer(m_unObjectId);

        OpenIpc();
        LoadSettings();
        m_presentTimer.Open();
        m_poseTimer.Open();

        vr::VRProperties()->SetStringProperty(m_ulPropertyContainer, vr::Prop_ModelNumber_String, "AuraVR 2K Cardboard");
        vr::VRProperties()->SetStringProperty(m_ulPropertyContainer, vr::Prop_SerialNumber_String, "AURAVR-2K-0001");
        vr::VRProperties()->SetStringProperty(m_ulPropertyContainer, vr::Prop_ManufacturerName_String, "AuraVR");
        vr::VRProperties()->SetStringProperty(m_ulPropertyContainer, vr::Prop_RenderModelName_String, "generic_hmd");

        vr::VRProperties()->SetFloatProperty(m_ulPropertyContainer, vr::Prop_UserIpdMeters_Float, m_ipdMeters);
        vr::VRProperties()->SetFloatProperty(m_ulPropertyContainer, vr::Prop_UserHeadToEyeDepthMeters_Float, 0.015f);
        vr::VRProperties()->SetFloatProperty(m_ulPropertyContainer, vr::Prop_DisplayFrequency_Float, m_fps);
        vr::VRProperties()->SetFloatProperty(m_ulPropertyContainer, vr::Prop_SecondsFromVsyncToPhotons_Float, 1.0f / m_fps);

        // Reasonable large bounds so SteamVR never clamps or disables Direct/Virtual display
        vr::VRProperties()->SetUint64Property(m_ulPropertyContainer, vr::Prop_CurrentUniverseId_Uint64, 2);
        vr::VRProperties()->SetBoolProperty(m_ulPropertyContainer, vr::Prop_IsOnDesktop_Bool, false);
        vr::VRProperties()->SetBoolProperty(m_ulPropertyContainer, vr::Prop_ContainsProximitySensor_Bool, false);
        vr::VRProperties()->SetInt32Property(m_ulPropertyContainer, vr::Prop_DeviceClass_Int32, vr::TrackedDeviceClass_HMD);

        // Input profile fallback so SteamVR recognizes generic HMD buttons/proximity
        vr::VRProperties()->SetStringProperty(m_ulPropertyContainer, vr::Prop_InputProfilePath_String, "{null}/input/null_profile.json");

        if (m_ctrlShm) {
            m_ctrlShm->sharedTextureHandle = 0;
            m_ctrlShm->driverFrameSeq = 0;
            m_ctrlShm->useCpuFrameCopy = 0;
            m_frameCounter = 0;
            m_ctrlShm->driverActiveWidth = m_width;
            m_ctrlShm->driverActiveHeight = m_height;
            m_ctrlShm->driverActive = 1;
        }
        vr::VRDriverLog()->Log("AuraVR HMD activado. Esperando cuadros del compositor.");

        m_running.store(true);
        m_poseThread = std::thread(&AuraHmdDriver::PoseLoop, this);

        return vr::VRInitError_None;
    }

    void Deactivate() override {
        m_running.store(false);
        if (m_poseThread.joinable()) {
            m_poseThread.join();
        }
        if (m_ctrlShm) {
            m_ctrlShm->driverActive = 0;
            m_ctrlShm->sharedTextureHandle = 0;
        }
        CleanupResources();
        m_unObjectId = vr::k_unTrackedDeviceIndexInvalid;
    }

    void EnterStandby() override {}

    void* GetComponent(const char* pchComponentNameAndVersion) override {
        if (!pchComponentNameAndVersion) return nullptr;
        if (strcmp(pchComponentNameAndVersion, vr::IVRDisplayComponent_Version) == 0) {
            return static_cast<vr::IVRDisplayComponent*>(this);
        }
        if (strcmp(pchComponentNameAndVersion, vr::IVRVirtualDisplay_Version) == 0) {
            return static_cast<vr::IVRVirtualDisplay*>(this);
        }
        return nullptr;
    }

    void DebugRequest(const char* pchRequest, char* pchResponseBuffer, uint32_t unResponseBufferSize) override {
        if (unResponseBufferSize >= 1) {
            pchResponseBuffer[0] = 0;
        }
    }

    vr::DriverPose_t GetPose() override {
        return BuildCurrentPose();
    }

    // --- IVRDisplayComponent ---
    void GetWindowBounds(int32_t* pnX, int32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) override {
        *pnX = 0;
        *pnY = 0;
        *pnWidth = m_width;
        *pnHeight = m_height;
    }

    bool IsDisplayOnDesktop() override { return false; }
    bool IsDisplayRealDisplay() override { return false; }

    void GetRecommendedRenderTargetSize(uint32_t* pnWidth, uint32_t* pnHeight) override {
        float scale = (m_renderScale >= 0.5f && m_renderScale <= 2.0f) ? m_renderScale : 1.0f;
        *pnWidth = static_cast<uint32_t>((m_width / 2.0f) * scale);
        *pnHeight = static_cast<uint32_t>(m_height * scale);
    }

    void GetEyeOutputViewport(vr::EVREye eEye, uint32_t* pnX, uint32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) override {
        *pnY = 0;
        *pnWidth = m_width / 2;
        *pnHeight = m_height;
        *pnX = (eEye == vr::Eye_Left) ? 0 : (m_width / 2);
    }

    void GetProjectionRaw(vr::EVREye eEye, float* pfLeft, float* pfRight, float* pfTop, float* pfBottom) override {
        // Symmetric or slightly asymmetric cardboard FOV
        float halfFovRad = (m_fovDegrees * 0.5f) * static_cast<float>(M_PI / 180.0);
        float t = tanf(halfFovRad);
        float eyeAspect = static_cast<float>(m_width / 2) / static_cast<float>(m_height);
        float h = t * eyeAspect;
        *pfLeft = -h;
        *pfRight = h;
        *pfTop = -t;
        *pfBottom = t;
    }

    vr::DistortionCoordinates_t ComputeDistortion(vr::EVREye eEye, float fU, float fV) override {
        // Linear pass-through: Phone WebGL2 shader performs custom Cardboard lens distortion!
        vr::DistortionCoordinates_t coords{};
        coords.rfRed[0] = fU;
        coords.rfRed[1] = fV;
        coords.rfGreen[0] = fU;
        coords.rfGreen[1] = fV;
        coords.rfBlue[0] = fU;
        coords.rfBlue[1] = fV;
        return coords;
    }

    bool ComputeInverseDistortion(vr::HmdVector2_t* pResult, vr::EVREye eEye, uint32_t unChannel, float fU, float fV) override {
        if (pResult) {
            pResult->v[0] = fU;
            pResult->v[1] = fV;
        }
        return true;
    }

    // --- IVRVirtualDisplay ---
    void Present(const vr::PresentInfo_t* pPresentInfo, uint32_t unPresentInfoSize) override {
        if (!pPresentInfo || unPresentInfoSize < sizeof(vr::PresentInfo_t) || !pPresentInfo->backbufferTextureHandle) return;
        std::lock_guard<std::mutex> lk(m_d3dMutex);

        HANDLE hBackbuffer = reinterpret_cast<HANDLE>(static_cast<uintptr_t>(pPresentInfo->backbufferTextureHandle));
        if (!EnsureD3D(hBackbuffer)) {
            return;
        }

        auto found = m_backbuffers.find(hBackbuffer);
        if (found == m_backbuffers.end()) {
            ID3D11Texture2D* texture = nullptr;
            HRESULT hr = m_device->OpenSharedResource(hBackbuffer, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&texture));
            if (FAILED(hr) && m_device1) {
                hr = m_device1->OpenSharedResource1(hBackbuffer, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&texture));
            }
            if (FAILED(hr) || !texture) return;
            if (m_backbuffers.size() >= 8) ClearBackbuffers();
            found = m_backbuffers.emplace(hBackbuffer, texture).first;
        }
        ID3D11Texture2D* srcTex = found->second;

        D3D11_TEXTURE2D_DESC srcDesc{};
        srcTex->GetDesc(&srcDesc);

        if (!EnsureSharedOutTexture(srcDesc.Width, srcDesc.Height, srcDesc.Format)) {
            return;
        }

        // Handle keyed mutex if present
        IDXGIKeyedMutex* srcKeyed = nullptr;
        if (SUCCEEDED(srcTex->QueryInterface(__uuidof(IDXGIKeyedMutex), reinterpret_cast<void**>(&srcKeyed))) && srcKeyed) {
            if (srcKeyed->AcquireSync(0, 0) != S_OK) {
                srcKeyed->Release();
                return;
            }
        }

        if (m_outKeyed->AcquireSync(0, 0) != S_OK) {
            if (srcKeyed) { srcKeyed->ReleaseSync(0); srcKeyed->Release(); }
            return;
        }
        m_context->CopyResource(m_sharedOutTex, srcTex);
        m_context->Flush();
        m_outKeyed->ReleaseSync(0);
        if (srcKeyed) {
            srcKeyed->ReleaseSync(0);
            srcKeyed->Release();
        }

        // Optional CPU fallback copy if AuraVR.Server requested it (e.g., hybrid Optimus cross-GPU)
        if (m_ctrlShm && m_ctrlShm->useCpuFrameCopy && m_frameShm &&
            EnsureStagingTexture(srcDesc.Width, srcDesc.Height, srcDesc.Format) &&
            m_outKeyed->AcquireSync(0, 0) == S_OK) {
            m_context->CopyResource(m_stagingTex, m_sharedOutTex);
            m_context->Flush();
            m_outKeyed->ReleaseSync(0);
            m_cpuFramePending = true;
        }

        if (m_frameCounter++ == 0) vr::VRDriverLog()->Log("AuraVR recibió el primer cuadro de SteamVR.");
        if (m_ctrlShm) {
            m_ctrlShm->driverActiveWidth = srcDesc.Width;
            m_ctrlShm->driverActiveHeight = srcDesc.Height;
            InterlockedExchange64(reinterpret_cast<volatile LONG64*>(&m_ctrlShm->driverFrameSeq), static_cast<LONG64>(m_frameCounter));
        }
        if (m_hFrameEvent) SetEvent(m_hFrameEvent);
        QueryPerformanceCounter(&m_lastPresentQpc);
    }

    void PublishCpuFrame() {
        std::lock_guard<std::mutex> lock(m_d3dMutex);
        if (!m_cpuFramePending || !m_frameShm || !m_stagingTex) return;
        m_cpuFramePending = false;
        D3D11_TEXTURE2D_DESC srcDesc{};
        m_stagingTex->GetDesc(&srcDesc);
        if (srcDesc.Format != DXGI_FORMAT_B8G8R8A8_UNORM &&
            srcDesc.Format != DXGI_FORMAT_B8G8R8A8_UNORM_SRGB &&
            srcDesc.Format != DXGI_FORMAT_R8G8B8A8_UNORM &&
            srcDesc.Format != DXGI_FORMAT_R8G8B8A8_UNORM_SRGB) return;
        if (srcDesc.Width > AURAVR_MAX_FRAME_WIDTH || srcDesc.Height > AURAVR_MAX_FRAME_HEIGHT) return;
        D3D11_MAPPED_SUBRESOURCE mapped{};
        if (FAILED(m_context->Map(m_stagingTex, 0, D3D11_MAP_READ, 0, &mapped))) return;

        uint32_t dstStride = srcDesc.Width * 4;
        uint8_t* dst = reinterpret_cast<uint8_t*>(m_frameShm) + sizeof(AuraVRFrameShmHeader);
        const uint8_t* src = static_cast<const uint8_t*>(mapped.pData);
        ++m_frameShm->frameSeq;
        MemoryBarrier();
        for (uint32_t y = 0; y < srcDesc.Height; ++y) {
            memcpy(dst + static_cast<size_t>(y) * dstStride, src + static_cast<size_t>(y) * mapped.RowPitch, dstStride);
        }
        m_context->Unmap(m_stagingTex, 0);

        m_frameShm->magic = AURAVR_IPC_MAGIC;
        m_frameShm->width = srcDesc.Width;
        m_frameShm->height = srcDesc.Height;
        m_frameShm->stride = dstStride;
        m_frameShm->format = static_cast<uint32_t>(srcDesc.Format);
        m_frameShm->dataSize = dstStride * srcDesc.Height;
        MemoryBarrier();
        ++m_frameShm->frameSeq;
        if (m_hFrameEvent) SetEvent(m_hFrameEvent);
    }

    void WaitForPresent() override {
        PublishCpuFrame();
        // Pace compositor gently according to target FPS
        LARGE_INTEGER now{};
        QueryPerformanceCounter(&now);
        if (m_qpcFreq.QuadPart > 0 && m_lastPresentQpc.QuadPart > 0) {
            double elapsedMs = (static_cast<double>(now.QuadPart - m_lastPresentQpc.QuadPart) * 1000.0) / static_cast<double>(m_qpcFreq.QuadPart);
            double frameBudgetMs = 1000.0 / m_fps;
            m_presentTimer.Wait(static_cast<LONGLONG>((frameBudgetMs - elapsedMs) * 10000.0));
        }
    }

    bool GetTimeSinceLastVsync(float* pfSecondsSinceLastVsync, uint64_t* pulFrameCounter) override {
        LARGE_INTEGER now{};
        QueryPerformanceCounter(&now);
        float sec = 0.0f;
        if (m_qpcFreq.QuadPart > 0 && m_lastPresentQpc.QuadPart > 0) {
            sec = static_cast<float>(now.QuadPart - m_lastPresentQpc.QuadPart) / static_cast<float>(m_qpcFreq.QuadPart);
        }
        if (pfSecondsSinceLastVsync) *pfSecondsSinceLastVsync = sec;
        if (pulFrameCounter) *pulFrameCounter = m_frameCounter;
        return true;
    }

    vr::DriverPose_t BuildCurrentPose() {
        std::lock_guard<std::mutex> lock(m_poseMutex);
        m_latestPose.ReadLatest(m_ctrlShm, m_poseKinematicsShm);
        vr::DriverPose_t pose{};
        pose.qWorldFromDriverRotation = { 1.0, 0.0, 0.0, 0.0 };
        pose.qDriverFromHeadRotation = { 1.0, 0.0, 0.0, 0.0 };
        pose.result = vr::TrackingResult_Running_OK;
        pose.poseIsValid = true;
        pose.willDriftInYaw = false;
        pose.shouldApplyHeadModel = false;
        pose.deviceIsConnected = true;

        pose.qRotation = { m_latestPose.qw, m_latestPose.qx, m_latestPose.qy, m_latestPose.qz };
        pose.vecPosition[0] = m_latestPose.px;
        pose.vecPosition[1] = m_latestPose.py;
        pose.vecPosition[2] = m_latestPose.pz;
        if (m_latestPose.timestampQpc && m_qpcFreq.QuadPart > 0) {
            LARGE_INTEGER now{};
            QueryPerformanceCounter(&now);
            const auto ticks = now.QuadPart - static_cast<LONGLONG>(m_latestPose.timestampQpc);
            const double age = static_cast<double>(ticks) / m_qpcFreq.QuadPart;
            const double staleAfter = m_latestPose.hasKinematics ? 0.125 : 0.04;
            if (age >= 0 && age <= staleAfter) {
                pose.poseTimeOffset = -age;
                // A late positional sample still has a useful measured transform.
                // Ease off prediction before holding it instead of extrapolating a dropout.
                const double gain = m_latestPose.hasKinematics ? std::clamp((staleAfter - age) / 0.04, 0.0, 1.0) : 1;
                pose.vecVelocity[0] = gain * m_latestPose.vx;
                pose.vecVelocity[1] = gain * m_latestPose.vy;
                pose.vecVelocity[2] = gain * m_latestPose.vz;
                pose.vecAngularVelocity[0] = gain * m_latestPose.avx;
                pose.vecAngularVelocity[1] = gain * m_latestPose.avy;
                pose.vecAngularVelocity[2] = gain * m_latestPose.avz;
            }
        }
        return pose;
    }

private:
    void OpenIpc() {
        std::lock_guard<std::mutex> lock(m_poseMutex);
        QueryPerformanceFrequency(&m_qpcFreq);
        QueryPerformanceCounter(&m_lastPresentQpc);

        m_hCtrlMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(AuraVRControlShm), AURAVR_SHM_CONTROL);
        if (m_hCtrlMap) {
            bool existed = (GetLastError() == ERROR_ALREADY_EXISTS);
            m_ctrlShm = static_cast<AuraVRControlShm*>(MapViewOfFile(m_hCtrlMap, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(AuraVRControlShm)));
            if (m_ctrlShm && (!existed || m_ctrlShm->magic != AURAVR_IPC_MAGIC)) {
                memset(m_ctrlShm, 0, sizeof(AuraVRControlShm));
                m_ctrlShm->magic = AURAVR_IPC_MAGIC;
                m_ctrlShm->version = AURAVR_IPC_VERSION;
                m_ctrlShm->targetWidth = 2560;
                m_ctrlShm->targetHeight = 1440;
                m_ctrlShm->targetFps = 60.0f;
                m_ctrlShm->ipdMeters = 0.063f;
                m_ctrlShm->fovDegrees = 100.0f;
                m_ctrlShm->renderScale = 1.0f;
                m_ctrlShm->qw = 1.0;
                m_ctrlShm->py = 1.65;
            }
        }

        m_hPoseKinematicsMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0,
            sizeof(AuraVRPoseKinematicsShm), AURAVR_SHM_POSE_KINEMATICS);
        if (m_hPoseKinematicsMap) {
            m_poseKinematicsShm = static_cast<const AuraVRPoseKinematicsShm*>(
                MapViewOfFile(m_hPoseKinematicsMap, FILE_MAP_READ, 0, 0, sizeof(AuraVRPoseKinematicsShm)));
        }

        size_t frameMapSize = sizeof(AuraVRFrameShmHeader) + AURAVR_MAX_FRAME_BYTES;
        m_hFrameMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, static_cast<DWORD>(frameMapSize), AURAVR_SHM_FRAME);
        if (m_hFrameMap) {
            m_frameShm = static_cast<AuraVRFrameShmHeader*>(MapViewOfFile(m_hFrameMap, FILE_MAP_ALL_ACCESS, 0, 0, frameMapSize));
        }

        m_hFrameEvent = CreateEventW(nullptr, FALSE, FALSE, AURAVR_EVT_FRAME);
    }

    void LoadSettings() {
        // Prefer live IPC config from AuraVR.Server, fallback to SteamVR settings
        if (m_ctrlShm && m_ctrlShm->magic == AURAVR_IPC_MAGIC && m_ctrlShm->hmdConnected && m_ctrlShm->targetWidth >= 640 && m_ctrlShm->targetHeight >= 480) {
            m_width = m_ctrlShm->targetWidth;
            m_height = m_ctrlShm->targetHeight;
            m_fps = (m_ctrlShm->targetFps >= 15.0f && m_ctrlShm->targetFps <= AURAVR_MAX_FPS) ? m_ctrlShm->targetFps : 60.0f;
            m_ipdMeters = (m_ctrlShm->ipdMeters >= 0.045f && m_ctrlShm->ipdMeters <= 0.085f) ? m_ctrlShm->ipdMeters : 0.063f;
            m_fovDegrees = (m_ctrlShm->fovDegrees >= 60.0f && m_ctrlShm->fovDegrees <= 130.0f) ? m_ctrlShm->fovDegrees : 100.0f;
            m_renderScale = (m_ctrlShm->renderScale >= 0.5f && m_ctrlShm->renderScale <= 2.0f) ? m_ctrlShm->renderScale : 1.0f;
            return;
        }

        vr::EVRSettingsError err = vr::VRSettingsError_None;
        int32_t w = vr::VRSettings()->GetInt32("driver_auravr", "windowWidth", &err);
        int32_t h = vr::VRSettings()->GetInt32("driver_auravr", "windowHeight", &err);
        float fps = vr::VRSettings()->GetFloat("driver_auravr", "displayFrequency", &err);
        float fov = vr::VRSettings()->GetFloat("driver_auravr", "fovDegrees", &err);
        float ipd = vr::VRSettings()->GetFloat("driver_auravr", "ipdMeters", &err);
        float renderScale = vr::VRSettings()->GetFloat("driver_auravr", "renderScale", &err);
        m_width = (w >= 640) ? static_cast<uint32_t>(w) : 2560;
        m_height = (h >= 480) ? static_cast<uint32_t>(h) : 1440;
        m_fps = (fps >= 15.0f && fps <= AURAVR_MAX_FPS) ? fps : 60.0f;
        m_fovDegrees = (fov >= 60.0f) ? fov : 100.0f;
        if (ipd >= 0.045f && ipd <= 0.085f) m_ipdMeters = ipd;
        if (renderScale >= 0.5f && renderScale <= 2.0f) m_renderScale = renderScale;
    }

    bool EnsureD3D(HANDLE sampleSharedHandle) {
        if (m_device && m_context) return true;

        // Try creating D3D11 device on each DXGI adapter until OpenSharedResource succeeds on sampleSharedHandle
        IDXGIFactory1* factory = nullptr;
        if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory))) || !factory) {
            return false;
        }

        IDXGIAdapter1* adapter = nullptr;
        for (UINT idx = 0; factory->EnumAdapters1(idx, &adapter) != DXGI_ERROR_NOT_FOUND; ++idx) {
            DXGI_ADAPTER_DESC1 desc{};
            adapter->GetDesc1(&desc);
            if (desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) {
                adapter->Release();
                continue;
            }

            ID3D11Device* dev = nullptr;
            ID3D11DeviceContext* ctx = nullptr;
            D3D_FEATURE_LEVEL fl{};
            UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
            HRESULT hr = D3D11CreateDevice(adapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, flags, nullptr, 0,
                                           D3D11_SDK_VERSION, &dev, &fl, &ctx);
            if (SUCCEEDED(hr) && dev && ctx) {
                ID3D11Texture2D* testTex = nullptr;
                HRESULT openHr = dev->OpenSharedResource(sampleSharedHandle, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&testTex));
                if (FAILED(openHr)) {
                    ID3D11Device1* dev1 = nullptr;
                    if (SUCCEEDED(dev->QueryInterface(__uuidof(ID3D11Device1), reinterpret_cast<void**>(&dev1))) && dev1) {
                        openHr = dev1->OpenSharedResource1(sampleSharedHandle, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&testTex));
                        dev1->Release();
                    }
                }
                if (SUCCEEDED(openHr) && testTex) {
                    testTex->Release();
                    m_device = dev;
                    m_context = ctx;
                    m_device->QueryInterface(__uuidof(ID3D11Device1), reinterpret_cast<void**>(&m_device1));
                    if (m_ctrlShm) {
                        m_ctrlShm->adapterLuidLow = desc.AdapterLuid.LowPart;
                        m_ctrlShm->adapterLuidHigh = desc.AdapterLuid.HighPart;
                    }
                    adapter->Release();
                    factory->Release();
                    return true;
                }
                ctx->Release();
                dev->Release();
            }
            adapter->Release();
        }
        factory->Release();
        return false;
    }

    bool EnsureSharedOutTexture(uint32_t w, uint32_t h, DXGI_FORMAT fmt) {
        if (m_sharedOutTex && m_sharedW == w && m_sharedH == h && m_sharedFmt == fmt) {
            return true;
        }
        if (m_sharedOutTex) {
            if (m_outKeyed) { m_outKeyed->Release(); m_outKeyed = nullptr; }
            m_sharedOutTex->Release();
            m_sharedOutTex = nullptr;
        }

        D3D11_TEXTURE2D_DESC desc{};
        desc.Width = w;
        desc.Height = h;
        desc.MipLevels = 1;
        desc.ArraySize = 1;
        desc.Format = fmt;
        desc.SampleDesc.Count = 1;
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        desc.MiscFlags = D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;

        if (FAILED(m_device->CreateTexture2D(&desc, nullptr, &m_sharedOutTex)) || !m_sharedOutTex) {
            return false;
        }
        if (FAILED(m_sharedOutTex->QueryInterface(__uuidof(IDXGIKeyedMutex), reinterpret_cast<void**>(&m_outKeyed)))) {
            m_sharedOutTex->Release();
            m_sharedOutTex = nullptr;
            return false;
        }

        IDXGIResource* res = nullptr;
        HANDLE sharedHandle = nullptr;
        if (SUCCEEDED(m_sharedOutTex->QueryInterface(__uuidof(IDXGIResource), reinterpret_cast<void**>(&res))) && res) {
            res->GetSharedHandle(&sharedHandle);
            res->Release();
        }
        m_sharedW = w;
        m_sharedH = h;
        m_sharedFmt = fmt;
        if (m_ctrlShm) {
            m_ctrlShm->sharedTextureHandle = reinterpret_cast<uint64_t>(sharedHandle);
        }
        return true;
    }

    bool EnsureStagingTexture(uint32_t w, uint32_t h, DXGI_FORMAT fmt) {
        if (m_stagingTex && m_stagingW == w && m_stagingH == h && m_stagingFmt == fmt) {
            return true;
        }
        if (m_stagingTex) {
            m_stagingTex->Release();
            m_stagingTex = nullptr;
        }
        D3D11_TEXTURE2D_DESC desc{};
        desc.Width = w;
        desc.Height = h;
        desc.MipLevels = 1;
        desc.ArraySize = 1;
        desc.Format = fmt;
        desc.SampleDesc.Count = 1;
        desc.Usage = D3D11_USAGE_STAGING;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        if (FAILED(m_device->CreateTexture2D(&desc, nullptr, &m_stagingTex)) || !m_stagingTex) {
            return false;
        }
        m_stagingW = w;
        m_stagingH = h;
        m_stagingFmt = fmt;
        return true;
    }

    void PoseLoop() {
        const double hz = m_fps > 120.0f ? m_fps : 120.0;
        const auto interval = static_cast<LONGLONG>(10000000.0 / hz);
        while (m_running.load()) {
            auto start = std::chrono::steady_clock::now();
            if (m_unObjectId != vr::k_unTrackedDeviceIndexInvalid) {
                vr::DriverPose_t pose = BuildCurrentPose();
                vr::VRServerDriverHost()->TrackedDevicePoseUpdated(m_unObjectId, pose, sizeof(vr::DriverPose_t));
            }
            auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(
                std::chrono::steady_clock::now() - start);
            m_poseTimer.Wait(interval - elapsed.count() / 100);
        }
    }

    void ClearBackbuffers() {
        for (auto& entry : m_backbuffers) entry.second->Release();
        m_backbuffers.clear();
    }

    void CleanupResources() {
        std::lock_guard<std::mutex> lk(m_d3dMutex);
        std::lock_guard<std::mutex> poseLock(m_poseMutex);
        m_presentTimer.Close();
        m_poseTimer.Close();
        m_latestPose = AuraVRPoseSnapshot{};
        ClearBackbuffers();
        if (m_outKeyed) { m_outKeyed->Release(); m_outKeyed = nullptr; }
        if (m_stagingTex) { m_stagingTex->Release(); m_stagingTex = nullptr; }
        if (m_sharedOutTex) { m_sharedOutTex->Release(); m_sharedOutTex = nullptr; }
        if (m_device1) { m_device1->Release(); m_device1 = nullptr; }
        if (m_context) { m_context->Release(); m_context = nullptr; }
        if (m_device) { m_device->Release(); m_device = nullptr; }
        if (m_hFrameEvent) { CloseHandle(m_hFrameEvent); m_hFrameEvent = nullptr; }
        if (m_frameShm) { UnmapViewOfFile(m_frameShm); m_frameShm = nullptr; }
        if (m_hFrameMap) { CloseHandle(m_hFrameMap); m_hFrameMap = nullptr; }
        if (m_poseKinematicsShm) { UnmapViewOfFile(m_poseKinematicsShm); m_poseKinematicsShm = nullptr; }
        if (m_hPoseKinematicsMap) { CloseHandle(m_hPoseKinematicsMap); m_hPoseKinematicsMap = nullptr; }
        if (m_ctrlShm) { UnmapViewOfFile(m_ctrlShm); m_ctrlShm = nullptr; }
        if (m_hCtrlMap) { CloseHandle(m_hCtrlMap); m_hCtrlMap = nullptr; }
    }

    uint32_t m_unObjectId = vr::k_unTrackedDeviceIndexInvalid;
    vr::PropertyContainerHandle_t m_ulPropertyContainer = vr::k_ulInvalidPropertyContainer;

    uint32_t m_width = 2560;
    uint32_t m_height = 1440;
    float m_fps = 60.0f;
    FrameTimer m_presentTimer;
    FrameTimer m_poseTimer;
    float m_ipdMeters = 0.063f;
    float m_fovDegrees = 100.0f;
    float m_renderScale = 1.0f;

    std::atomic<bool> m_running{ false };
    std::thread m_poseThread;
    std::mutex m_poseMutex;
    AuraVRPoseSnapshot m_latestPose;

    HANDLE m_hCtrlMap = nullptr;
    AuraVRControlShm* m_ctrlShm = nullptr;
    HANDLE m_hPoseKinematicsMap = nullptr;
    const AuraVRPoseKinematicsShm* m_poseKinematicsShm = nullptr;
    HANDLE m_hFrameMap = nullptr;
    AuraVRFrameShmHeader* m_frameShm = nullptr;
    HANDLE m_hFrameEvent = nullptr;

    std::mutex m_d3dMutex;
    ID3D11Device* m_device = nullptr;
    ID3D11Device1* m_device1 = nullptr;
    ID3D11DeviceContext* m_context = nullptr;
    ID3D11Texture2D* m_sharedOutTex = nullptr;
    IDXGIKeyedMutex* m_outKeyed = nullptr;
    std::unordered_map<HANDLE, ID3D11Texture2D*> m_backbuffers;
    bool m_cpuFramePending = false;
    uint32_t m_sharedW = 0, m_sharedH = 0;
    DXGI_FORMAT m_sharedFmt = DXGI_FORMAT_UNKNOWN;
    ID3D11Texture2D* m_stagingTex = nullptr;
    uint32_t m_stagingW = 0, m_stagingH = 0;
    DXGI_FORMAT m_stagingFmt = DXGI_FORMAT_UNKNOWN;

    void* m_vtableServer[6]{};
    void* m_vtableDisplay[8]{};

    uint64_t m_frameCounter = 0;
    LARGE_INTEGER m_qpcFreq{};
    LARGE_INTEGER m_lastPresentQpc{};
};

static vr::DriverPose_t* MSVC_GetPose(void* thisPtr, vr::DriverPose_t* outPose) {
    auto* drv = reinterpret_cast<AuraHmdDriver*>(thisPtr);
    *outPose = drv->BuildCurrentPose();
    return outPose;
}

static vr::DistortionCoordinates_t* MSVC_ComputeDistortion(void* thisPtr, vr::DistortionCoordinates_t* outDist, vr::EVREye eEye, float fU, float fV) {
    // Note: thisPtr points to the IVRDisplayComponent subobject!
    (void)thisPtr;
    (void)eEye;
    outDist->rfRed[0] = fU;
    outDist->rfRed[1] = fV;
    outDist->rfGreen[0] = fU;
    outDist->rfGreen[1] = fV;
    outDist->rfBlue[0] = fU;
    outDist->rfBlue[1] = fV;
    return outDist;
}

class AuraServerProvider : public vr::IServerTrackedDeviceProvider {
public:
    vr::EVRInitError Init(vr::IVRDriverContext* pDriverContext) override {
        VR_INIT_SERVER_DRIVER_CONTEXT(pDriverContext);
        m_hmd = new AuraHmdDriver();
        if (!vr::VRServerDriverHost()->TrackedDeviceAdded("AURAVR-2K-0001", vr::TrackedDeviceClass_HMD, m_hmd)) {
            delete m_hmd;
            m_hmd = nullptr;
            return vr::VRInitError_Driver_HmdUnknown;
        }
        QueryPerformanceFrequency(&m_handClock);
        m_body.Init();
        m_handsMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(AuraVRHandsShm), AURAVR_SHM_HANDS);
        if (m_handsMap)
            m_handsShm = static_cast<const AuraVRHandsShm*>(MapViewOfFile(m_handsMap, FILE_MAP_READ, 0, 0, sizeof(AuraVRHandsShm)));
        return vr::VRInitError_None;
    }

    void Cleanup() override {
        m_body.Cleanup();
        delete m_hmd;
        m_hmd = nullptr;
        if (m_handsShm) { UnmapViewOfFile(m_handsShm); m_handsShm = nullptr; }
        if (m_handsMap) { CloseHandle(m_handsMap); m_handsMap = nullptr; }
        m_latestHands = {};
        m_handArrivalQpc = 0;
        for (size_t i = 0; i < 2; ++i) {
            m_handAdded[i] = false;
            m_handSeen[i] = false;
        }
        VR_CLEANUP_SERVER_DRIVER_CONTEXT();
    }

    const char* const* GetInterfaceVersions() override {
        return vr::k_InterfaceVersions;
    }

    void RunFrame() override {
        if (m_handClock.QuadPart == 0) return;
        bool received = false;
        const uint64_t seq = m_handsShm ? m_handsShm->sequence : 0;
        if (seq && !(seq & 1) && seq != m_latestHands.sequence) {
            MemoryBarrier();
            const AuraVRHandsShm sample{seq, m_handsShm->timestampQpc, m_handsShm->enabled,
                {m_handsShm->hands[0], m_handsShm->hands[1]}};
            MemoryBarrier();
            if (m_handsShm->sequence == seq) {
                m_latestHands = sample;
                received = true;
            }
        }
        LARGE_INTEGER now{};
        QueryPerformanceCounter(&now);
        if (received) m_handArrivalQpc = now.QuadPart;
        m_body.Update(now.QuadPart, static_cast<double>(m_handClock.QuadPart));
        const double age = (now.QuadPart - static_cast<LONGLONG>(m_latestHands.timestampQpc)) /
            static_cast<double>(m_handClock.QuadPart);
        const double silence = (now.QuadPart - m_handArrivalQpc) / static_cast<double>(m_handClock.QuadPart);
        // Use receipt time for link health, capture time for pose prediction.
        const bool phoneConnected = m_latestHands.enabled && silence < 5.0;
        const bool phoneFresh = phoneConnected && age >= 0 && age < 0.75 && silence < 0.42;
        const bool connected = phoneConnected || m_body.connected;
        vr::DriverPose_t head{};
        if (phoneFresh && ((m_latestHands.hands[0].flags | m_latestHands.hands[1].flags) & AURAVR_HAND_HEAD_RELATIVE))
            head = m_hmd->BuildCurrentPose();
        for (size_t i = 0; i < 2; ++i) {
            // A stalled stream is not evidence of a lost palm. Let the stale pose
            // expire, but wait for a release from this side or a disconnected phone.
            const auto& phone = m_latestHands.hands[i];
            const bool usePhone = phoneConnected && (phone.flags & AURAVR_HAND_TRACKED);
            const auto hand = usePhone ? phone : m_body.Wrist(i);
            const double sampleTime = usePhone
                ? m_latestHands.timestampQpc / static_cast<double>(m_handClock.QuadPart)
                : m_body.sampleTime;
            const bool fresh = usePhone ? phoneFresh : (hand.flags & AURAVR_HAND_TRACKED) != 0;
            // Register a role only when that hand has actually been tracked.
            // After registration, brief tracking loss leaves its connection alone.
            if (!connected) m_handSeen[i] = false;
            else if (fresh) m_handSeen[i] = true;
            const bool handConnected = connected && m_handSeen[i];
            if (handConnected && !m_handAdded[i]) {
                m_handAdded[i] = vr::VRServerDriverHost()->TrackedDeviceAdded(
                    i == 0 ? "AURAVR-HAND-L" : "AURAVR-HAND-R", vr::TrackedDeviceClass_Controller, &m_hands[i]);
            }
            if (m_handAdded[i]) m_hands[i].Publish(hand, handConnected, fresh,
                usePhone ? age : m_body.age, usePhone ? silence : m_body.age, sampleTime, usePhone,
                (hand.flags & AURAVR_HAND_HEAD_RELATIVE) ? head.vecPosition : nullptr);
        }
    }
    bool ShouldBlockStandbyMode() override { return false; }
    void EnterStandby() override {}
    void LeaveStandby() override {}

private:
    AuraHmdDriver* m_hmd = nullptr;
    AuraBodyDevices m_body;
    AuraHandController m_hands[2]{AuraHandController(true), AuraHandController(false)};
    bool m_handAdded[2]{};
    bool m_handSeen[2]{};
    HANDLE m_handsMap = nullptr;
    const AuraVRHandsShm* m_handsShm = nullptr;
    AuraVRHandsShm m_latestHands{};
    LARGE_INTEGER m_handClock{};
    LONGLONG m_handArrivalQpc = 0;
};

static AuraServerProvider g_serverProvider;

extern "C" __declspec(dllexport) void* HmdDriverFactory(const char* pInterfaceName, int* pReturnCode) {
    if (pInterfaceName && strcmp(vr::IServerTrackedDeviceProvider_Version, pInterfaceName) == 0) {
        return &g_serverProvider;
    }
    if (pReturnCode) {
        *pReturnCode = vr::VRInitError_Init_InterfaceNotFound;
    }
    return nullptr;
}
