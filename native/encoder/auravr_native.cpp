#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d11_1.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mftransform.h>
#include <mfidl.h>
#include <mferror.h>
#include <icodecapi.h>
#include <codecapi.h>
#include <wincodec.h>
#include <propvarutil.h>
#include <initguid.h>
#include <vector>
#include <string>
#include <cstring>
#include <cstdio>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <mutex>

#include "auravr_ipc.h"
#include "auravr_hands.h"
#include "frame_timer.h"

extern "C" {
    __declspec(dllexport) DWORD NvOptimusEnablement = 0x00000001;
    __declspec(dllexport) int AmdPowerXpressRequestHighPerformance = 1;
}

// Source modes:
// 0 = SteamVR Virtual Display (IVRVirtualDisplay)
// 1 = Desktop / Monitor (DXGI Output Duplication)
// 2 = Window Capture (HWND)
enum SourceMode {
    SRC_STEAMVR = 0,
    SRC_DESKTOP = 1,
    SRC_WINDOW  = 2
};

// SBS modes:
// 0 = PassThrough (already SBS or SteamVR SBS)
// 1 = MonoToSbs (duplicate 2D frame left+right)
// 2 = MonoToSbsFake3D (slight parallax shift for depth)
enum SbsMode {
    SBS_PASSTHROUGH = 0,
    SBS_MONO_DUPE   = 1,
    SBS_FAKE_3D     = 2
};

#pragma pack(push, 1)
struct NativeMonitorInfo {
    int32_t index;
    int32_t left;
    int32_t top;
    int32_t width;
    int32_t height;
    uint32_t luidLow;
    int32_t luidHigh;
    char name[128];
};

struct NativeDriverStatus {
    uint8_t driverActive;
    uint32_t activeWidth;
    uint32_t activeHeight;
    uint64_t driverFrameSeq;
    uint8_t usingCpuFallback;
    uint8_t usingHardwareEncoder;
    char encoderName[128];
};
#pragma pack(pop)

template <typename T>
static void SafeRelease(T*& p) {
    if (p) { p->Release(); p = nullptr; }
}

class NativeEngine {
public:
    bool Init() {
        std::lock_guard<std::mutex> lk(m_mutex);
        if (m_initialized) return true;

        SetProcessDPIAware();
        HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        m_comInit = SUCCEEDED(hr) || hr == S_FALSE;
        if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET))) {
            if (m_comInit) CoUninitialize();
            m_comInit = false;
            return false;
        }

        CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                         __uuidof(IWICImagingFactory), reinterpret_cast<void**>(&m_wicFactory));

        OpenIpc();
        m_frameTimer.Open();
        m_initialized = true;
        return true;
    }

    void Shutdown() {
        std::lock_guard<std::mutex> lk(m_mutex);
        ReleasePipeline();
        SafeRelease(m_wicFactory);
        CloseIpc();
        m_frameTimer.Close();
        if (m_initialized) {
            MFShutdown();
            if (m_comInit) CoUninitialize();
            m_initialized = false;
            m_comInit = false;
        }
    }

    int EnumMonitors(NativeMonitorInfo* outList, int maxCount) {
        if (!outList || maxCount <= 0) return 0;
        IDXGIFactory1* factory = nullptr;
        if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory))) || !factory) {
            return 0;
        }
        int count = 0;
        IDXGIAdapter1* adapter = nullptr;
        for (UINT a = 0; factory->EnumAdapters1(a, &adapter) != DXGI_ERROR_NOT_FOUND; ++a) {
            DXGI_ADAPTER_DESC1 adesc{};
            adapter->GetDesc1(&adesc);
            IDXGIOutput* output = nullptr;
            for (UINT o = 0; adapter->EnumOutputs(o, &output) != DXGI_ERROR_NOT_FOUND; ++o) {
                if (count >= maxCount) { output->Release(); break; }
                DXGI_OUTPUT_DESC odesc{};
                output->GetDesc(&odesc);
                NativeMonitorInfo& info = outList[count];
                memset(&info, 0, sizeof(info));
                info.index = count;
                info.left = odesc.DesktopCoordinates.left;
                info.top = odesc.DesktopCoordinates.top;
                info.width = odesc.DesktopCoordinates.right - odesc.DesktopCoordinates.left;
                info.height = odesc.DesktopCoordinates.bottom - odesc.DesktopCoordinates.top;
                info.luidLow = adesc.AdapterLuid.LowPart;
                info.luidHigh = adesc.AdapterLuid.HighPart;

                char devName[64]{};
                WideCharToMultiByte(CP_UTF8, 0, odesc.DeviceName, -1, devName, sizeof(devName), nullptr, nullptr);
                char adpName[64]{};
                WideCharToMultiByte(CP_UTF8, 0, adesc.Description, -1, adpName, sizeof(adpName), nullptr, nullptr);
                snprintf(info.name, sizeof(info.name), "%s (%dx%d) [%s]", devName, info.width, info.height, adpName);
                count++;
                output->Release();
            }
            adapter->Release();
        }
        factory->Release();
        return count;
    }

    bool Configure(int sourceMode, int monitorIndex, uint64_t targetHwnd,
                   int targetW, int targetH, int fps, int bitrateBps,
                   int sbsMode, int useH264, int jpegQuality,
                   float ipdMeters, float fovDegrees, float renderScale) {
        std::lock_guard<std::mutex> lk(m_mutex);
        if (!m_initialized) return false;

        targetW = std::clamp(targetW & ~3, 640, 3840);
        targetH = std::clamp(targetH & ~1, 480, 2160);
        fps = std::clamp(fps, 15, AURAVR_MAX_FPS);
        bitrateBps = std::clamp(bitrateBps, 2000000, 250000000);
        jpegQuality = std::clamp(jpegQuality, 30, 98);

        bool needRebuild = (m_sourceMode != sourceMode || m_monitorIndex != monitorIndex ||
                            m_targetW != targetW || m_targetH != targetH ||
                            m_fps != fps || m_useH264 != useH264 ||
                            abs(m_bitrateBps - bitrateBps) > 500000);

        m_sourceMode = sourceMode;
        m_monitorIndex = monitorIndex;
        m_targetHwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(targetHwnd));
        m_targetW = targetW;
        m_targetH = targetH;
        m_fps = fps;
        m_bitrateBps = bitrateBps;
        m_sbsMode = sbsMode;
        m_useH264 = useH264;
        m_jpegQuality = jpegQuality;

        if (m_ctrlShm) {
            m_ctrlShm->magic = AURAVR_IPC_MAGIC;
            m_ctrlShm->version = AURAVR_IPC_VERSION;
            m_ctrlShm->targetWidth = static_cast<uint32_t>(targetW);
            m_ctrlShm->targetHeight = static_cast<uint32_t>(targetH);
            m_ctrlShm->targetFps = static_cast<float>(fps);
            m_ctrlShm->ipdMeters = ipdMeters;
            m_ctrlShm->fovDegrees = fovDegrees;
            m_ctrlShm->renderScale = renderScale;
            m_ctrlShm->hmdConnected = (sourceMode == SRC_STEAMVR) ? 1 : 0;
        }

        if (needRebuild || !m_device) {
            ReleasePipeline();
            return BuildPipeline();
        }
        return true;
    }

    void UpdatePose(double qx, double qy, double qz, double qw,
                    double px, double py, double pz,
                    double avx, double avy, double avz,
                    const double* velocity = nullptr, uint32_t sampleAgeMicros = 0) {
        std::lock_guard<std::mutex> lock(m_ipcMutex);
        if (!m_ctrlShm) return;
        uint64_t nextSeq = m_ctrlShm->poseSeq | 1;
        m_ctrlShm->poseSeq = nextSeq;
        MemoryBarrier();
        m_ctrlShm->qx = qx;
        m_ctrlShm->qy = qy;
        m_ctrlShm->qz = qz;
        m_ctrlShm->qw = qw;
        m_ctrlShm->px = px;
        m_ctrlShm->py = py;
        m_ctrlShm->pz = pz;
        m_ctrlShm->avx = avx;
        m_ctrlShm->avy = avy;
        m_ctrlShm->avz = avz;
        LARGE_INTEGER now{};
        QueryPerformanceCounter(&now);
        const auto ago = static_cast<LONGLONG>(std::min(sampleAgeMicros, 1000000u)) * m_poseClock.QuadPart / 1000000;
        const auto timestamp = static_cast<uint64_t>(std::max<LONGLONG>(0, now.QuadPart - ago));
        m_ctrlShm->poseTimestampQpc = timestamp;
        if (m_poseKinematicsShm) {
            if (velocity) {
                *m_poseKinematicsShm = {
                    nextSeq + 1, timestamp,
                    std::isfinite(velocity[0]) ? velocity[0] : 0,
                    std::isfinite(velocity[1]) ? velocity[1] : 0,
                    std::isfinite(velocity[2]) ? velocity[2] : 0
                };
            } else {
                // An explicit legacy/fallback write ends any earlier linear prediction.
                m_poseKinematicsShm->poseSeq = 0;
            }
        }
        MemoryBarrier();
        m_ctrlShm->poseSeq = nextSeq + 1;
    }

    void ForceKeyFrame() {
        m_forceKeyFrame.store(true);
    }

    void UpdateHands(uint32_t enabled, const AuraVRHandState& left, const AuraVRHandState& right, uint32_t ageMs = 0) {
        std::lock_guard<std::mutex> lock(m_ipcMutex);
        WriteHands(enabled, left, right, ageMs);
    }

    void WaitFrameInterval(LONGLONG ticks) {
        m_frameTimer.Wait(ticks);
    }

    void GetDriverStatus(NativeDriverStatus* outStatus) {
        if (!outStatus) return;
        memset(outStatus, 0, sizeof(*outStatus));
        if (m_ctrlShm) {
            outStatus->driverActive = m_ctrlShm->driverActive;
            outStatus->activeWidth = m_ctrlShm->driverActiveWidth;
            outStatus->activeHeight = m_ctrlShm->driverActiveHeight;
            outStatus->driverFrameSeq = m_ctrlShm->driverFrameSeq;
            outStatus->usingCpuFallback = m_ctrlShm->useCpuFrameCopy;
        }
        outStatus->usingHardwareEncoder = m_isHardwareEncoder ? 1 : 0;
        snprintf(outStatus->encoderName, sizeof(outStatus->encoderName), "%s", m_encoderName.c_str());
    }

    int CaptureAndEncode(uint8_t* outBuf, int maxOutBytes, int* outBytes,
                         int* outIsKey, int* outCodec, int* outWidth, int* outHeight,
                         char* outInfo, int maxInfoLen) {
        if (!outBuf || maxOutBytes <= 0 || !outBytes) return -1;
        *outBytes = 0;
        if (outIsKey) *outIsKey = 0;
        if (outCodec) *outCodec = m_useH264 ? 1 : 2;
        if (outWidth) *outWidth = m_targetW;
        if (outHeight) *outHeight = m_targetH;

        std::lock_guard<std::mutex> lk(m_mutex);
        if (!m_initialized || !m_device) {
            if (!BuildPipeline()) {
                if (outInfo) snprintf(outInfo, maxInfoLen, "D3D11 pipeline not ready");
                return -2;
            }
        }

        ID3D11Texture2D* srcTex = nullptr;
        uint32_t srcW = 0, srcH = 0;
        bool releaseSrc = false;
        bool isNewFrame = false;

        int capRes = AcquireSourceTexture(&srcTex, &srcW, &srcH, &releaseSrc, &isNewFrame);
        if (capRes < 0 || !srcTex) {
            if (outInfo) snprintf(outInfo, maxInfoLen, "Waiting for source frame (%d)", capRes);
            return capRes;
        }

        int encRes = -3;
        if (m_h264Mft && ProcessFrameToTarget(srcTex, srcW, srcH, m_nv12OutView, true)) {
            encRes = EncodeH264(outBuf, maxOutBytes, outBytes, outIsKey);
            if (outCodec) *outCodec = 1;
        }
        if (encRes < 0) {
            if (m_h264Mft) {
                ReleaseH264Encoder();
                m_encoderName = "WIC JPEG (fallo H.264)";
                m_isHardwareEncoder = false;
            }
            if (ProcessFrameToTarget(srcTex, srcW, srcH, m_bgraOutView, false)) {
                encRes = EncodeJpeg(outBuf, maxOutBytes, outBytes);
                if (outIsKey) *outIsKey = 1;
                if (outCodec) *outCodec = 2;
            }
        }
        if (releaseSrc) {
            srcTex->Release();
        }
        if (m_sourceMode == SRC_DESKTOP && m_dupl && isNewFrame) {
            m_dupl->ReleaseFrame();
        }
        if (outInfo) {
            snprintf(outInfo, maxInfoLen, "%s %dx%d", m_encoderName.c_str(), m_targetW, m_targetH);
        }
        return encRes;
    }

private:
    void WriteHands(uint32_t enabled, const AuraVRHandState& left, const AuraVRHandState& right, uint32_t ageMs = 0) {
        if (!m_handsShm) return;
        const uint64_t writing = m_handsShm->sequence | 1;
        m_handsShm->sequence = writing;
        MemoryBarrier();
        LARGE_INTEGER now{};
        LARGE_INTEGER frequency{};
        QueryPerformanceCounter(&now);
        QueryPerformanceFrequency(&frequency);
        const auto cameraDelay = static_cast<LONGLONG>(std::min(ageMs, 250u)) * frequency.QuadPart / 1000;
        m_handsShm->timestampQpc = static_cast<uint64_t>(now.QuadPart - cameraDelay);
        m_handsShm->enabled = enabled;
        m_handsShm->hands[0] = left;
        m_handsShm->hands[1] = right;
        MemoryBarrier();
        m_handsShm->sequence = writing + 1;
    }

    void OpenIpc() {
        std::lock_guard<std::mutex> lock(m_ipcMutex);
        QueryPerformanceFrequency(&m_poseClock);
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
            m_poseKinematicsShm = static_cast<AuraVRPoseKinematicsShm*>(
                MapViewOfFile(m_hPoseKinematicsMap, FILE_MAP_WRITE, 0, 0, sizeof(AuraVRPoseKinematicsShm)));
        }
        size_t frameMapSize = sizeof(AuraVRFrameShmHeader) + AURAVR_MAX_FRAME_BYTES;
        m_hFrameMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, static_cast<DWORD>(frameMapSize), AURAVR_SHM_FRAME);
        if (m_hFrameMap) {
            m_frameShm = static_cast<AuraVRFrameShmHeader*>(MapViewOfFile(m_hFrameMap, FILE_MAP_ALL_ACCESS, 0, 0, frameMapSize));
        }
        m_hFrameEvent = CreateEventW(nullptr, FALSE, FALSE, AURAVR_EVT_FRAME);
        m_hHandsMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(AuraVRHandsShm), AURAVR_SHM_HANDS);
        if (m_hHandsMap) {
            m_handsShm = static_cast<AuraVRHandsShm*>(MapViewOfFile(m_hHandsMap, FILE_MAP_WRITE, 0, 0, sizeof(AuraVRHandsShm)));
            WriteHands(0, {}, {});
        }
    }

    void CloseIpc() {
        std::lock_guard<std::mutex> lock(m_ipcMutex);
        WriteHands(0, {}, {});
        if (m_handsShm) { UnmapViewOfFile(m_handsShm); m_handsShm = nullptr; }
        if (m_hHandsMap) { CloseHandle(m_hHandsMap); m_hHandsMap = nullptr; }
        if (m_poseKinematicsShm) {
            m_poseKinematicsShm->poseSeq = 0;
            UnmapViewOfFile(m_poseKinematicsShm);
            m_poseKinematicsShm = nullptr;
        }
        if (m_hPoseKinematicsMap) { CloseHandle(m_hPoseKinematicsMap); m_hPoseKinematicsMap = nullptr; }
        if (m_ctrlShm) m_ctrlShm->hmdConnected = 0;
        if (m_hFrameEvent) { CloseHandle(m_hFrameEvent); m_hFrameEvent = nullptr; }
        if (m_frameShm) { UnmapViewOfFile(m_frameShm); m_frameShm = nullptr; }
        if (m_hFrameMap) { CloseHandle(m_hFrameMap); m_hFrameMap = nullptr; }
        if (m_ctrlShm) { UnmapViewOfFile(m_ctrlShm); m_ctrlShm = nullptr; }
        if (m_hCtrlMap) { CloseHandle(m_hCtrlMap); m_hCtrlMap = nullptr; }
    }

    bool BuildPipeline() {
        // Choose adapter:
        // If SRC_DESKTOP, match monitorIndex's adapter.
        // If SRC_STEAMVR and driver reported adapterLuid, match that LUID.
        // Otherwise pick highest-VRAM hardware adapter (RTX 2050!).
        IDXGIFactory1* factory = nullptr;
        if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory))) || !factory) {
            return false;
        }

        IDXGIAdapter1* chosenAdapter = nullptr;
        IDXGIOutput* chosenOutput = nullptr;

        if (m_sourceMode == SRC_DESKTOP) {
            int count = 0;
            IDXGIAdapter1* adp = nullptr;
            for (UINT a = 0; factory->EnumAdapters1(a, &adp) != DXGI_ERROR_NOT_FOUND; ++a) {
                IDXGIOutput* out = nullptr;
                for (UINT o = 0; adp->EnumOutputs(o, &out) != DXGI_ERROR_NOT_FOUND; ++o) {
                    if (count == m_monitorIndex) {
                        chosenAdapter = adp;
                        chosenOutput = out;
                        break;
                    }
                    count++;
                    out->Release();
                }
                if (chosenAdapter) break;
                adp->Release();
            }
        }

        if (!chosenAdapter && m_sourceMode == SRC_STEAMVR && m_ctrlShm &&
            (m_ctrlShm->adapterLuidLow != 0 || m_ctrlShm->adapterLuidHigh != 0)) {
            IDXGIAdapter1* adp = nullptr;
            for (UINT a = 0; factory->EnumAdapters1(a, &adp) != DXGI_ERROR_NOT_FOUND; ++a) {
                DXGI_ADAPTER_DESC1 desc{};
                adp->GetDesc1(&desc);
                if (desc.AdapterLuid.LowPart == m_ctrlShm->adapterLuidLow &&
                    desc.AdapterLuid.HighPart == m_ctrlShm->adapterLuidHigh) {
                    chosenAdapter = adp;
                    break;
                }
                adp->Release();
            }
        }

        if (!chosenAdapter) {
            SIZE_T bestVram = 0;
            IDXGIAdapter1* adp = nullptr;
            for (UINT a = 0; factory->EnumAdapters1(a, &adp) != DXGI_ERROR_NOT_FOUND; ++a) {
                DXGI_ADAPTER_DESC1 desc{};
                adp->GetDesc1(&desc);
                if (desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) {
                    adp->Release();
                    continue;
                }
                if (!chosenAdapter || desc.DedicatedVideoMemory > bestVram) {
                    if (chosenAdapter) chosenAdapter->Release();
                    chosenAdapter = adp;
                    bestVram = desc.DedicatedVideoMemory;
                } else {
                    adp->Release();
                }
            }
        }

        D3D_FEATURE_LEVEL fl{};
        UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
        HRESULT hr = D3D11CreateDevice(chosenAdapter,
                                       chosenAdapter ? D3D_DRIVER_TYPE_UNKNOWN : D3D_DRIVER_TYPE_HARDWARE,
                                       nullptr, flags, nullptr, 0, D3D11_SDK_VERSION,
                                       &m_device, &fl, &m_context);

        if (FAILED(hr)) {
            // Retry without VIDEO_SUPPORT if adapter driver is picky
            hr = D3D11CreateDevice(chosenAdapter,
                                   chosenAdapter ? D3D_DRIVER_TYPE_UNKNOWN : D3D_DRIVER_TYPE_HARDWARE,
                                   nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION,
                                   &m_device, &fl, &m_context);
        }

        if (SUCCEEDED(hr) && m_device) {
            DXGI_ADAPTER_DESC1 adapterDesc{};
            if (chosenAdapter && SUCCEEDED(chosenAdapter->GetDesc1(&adapterDesc)))
                m_adapterLuid = adapterDesc.AdapterLuid;
            ID3D10Multithread* mt = nullptr;
            if (SUCCEEDED(m_device->QueryInterface(__uuidof(ID3D10Multithread), reinterpret_cast<void**>(&mt))) && mt) {
                mt->SetMultithreadProtected(TRUE);
                mt->Release();
            }
            m_device->QueryInterface(__uuidof(ID3D11Device1), reinterpret_cast<void**>(&m_device1));
            m_device->QueryInterface(__uuidof(ID3D11VideoDevice), reinterpret_cast<void**>(&m_videoDevice));
            m_context->QueryInterface(__uuidof(ID3D11VideoContext), reinterpret_cast<void**>(&m_videoContext));

            if (chosenOutput) {
                DXGI_OUTPUT_DESC odesc{};
                chosenOutput->GetDesc(&odesc);
                m_monLeft = odesc.DesktopCoordinates.left;
                m_monTop = odesc.DesktopCoordinates.top;
                m_monW = std::max(16L, odesc.DesktopCoordinates.right - odesc.DesktopCoordinates.left);
                m_monH = std::max(16L, odesc.DesktopCoordinates.bottom - odesc.DesktopCoordinates.top);
                IDXGIOutput1* out1 = nullptr;
                if (SUCCEEDED(chosenOutput->QueryInterface(__uuidof(IDXGIOutput1), reinterpret_cast<void**>(&out1))) && out1) {
                    out1->DuplicateOutput(m_device, &m_dupl);
                    out1->Release();
                }
            }
        }

        if (chosenOutput) chosenOutput->Release();
        if (chosenAdapter) chosenAdapter->Release();
        factory->Release();

        if (!m_device || !m_context) {
            ReleasePipeline();
            return false;
        }

        CreateOutputTextures();
        if (m_useH264) {
            InitH264Encoder();
        } else {
            m_encoderName = "WIC JPEG";
            m_isHardwareEncoder = false;
        }
        return true;
    }

    void CreateOutputTextures() {
        // NV12 texture for H.264 encoder
        D3D11_TEXTURE2D_DESC nvDesc{};
        nvDesc.Width = static_cast<UINT>(m_targetW);
        nvDesc.Height = static_cast<UINT>(m_targetH);
        nvDesc.MipLevels = 1;
        nvDesc.ArraySize = 1;
        nvDesc.Format = DXGI_FORMAT_NV12;
        nvDesc.SampleDesc.Count = 1;
        nvDesc.Usage = D3D11_USAGE_DEFAULT;
        nvDesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        m_device->CreateTexture2D(&nvDesc, nullptr, &m_nv12Tex);

        nvDesc.Usage = D3D11_USAGE_STAGING;
        nvDesc.BindFlags = 0;
        nvDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        m_device->CreateTexture2D(&nvDesc, nullptr, &m_nv12Staging);

        // BGRA texture for JPEG fallback & VideoProcessor output
        D3D11_TEXTURE2D_DESC bgDesc{};
        bgDesc.Width = static_cast<UINT>(m_targetW);
        bgDesc.Height = static_cast<UINT>(m_targetH);
        bgDesc.MipLevels = 1;
        bgDesc.ArraySize = 1;
        bgDesc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        bgDesc.SampleDesc.Count = 1;
        bgDesc.Usage = D3D11_USAGE_DEFAULT;
        bgDesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        m_device->CreateTexture2D(&bgDesc, nullptr, &m_bgraOutTex);

        bgDesc.Usage = D3D11_USAGE_STAGING;
        bgDesc.BindFlags = 0;
        bgDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        m_device->CreateTexture2D(&bgDesc, nullptr, &m_bgraStaging);
    }

    bool EnsureVideoProcessor(uint32_t srcW, uint32_t srcH) {
        if (!m_videoDevice || !m_videoContext) return false;
        if (m_videoProc && m_vpSrcW == srcW && m_vpSrcH == srcH) return true;

        SafeRelease(m_nv12OutView);
        SafeRelease(m_bgraOutView);
        SafeRelease(m_videoProc);
        SafeRelease(m_vpEnum);

        D3D11_VIDEO_PROCESSOR_CONTENT_DESC content{};
        content.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
        content.InputFrameRate.Numerator = static_cast<UINT>(m_fps);
        content.InputFrameRate.Denominator = 1;
        content.InputWidth = srcW;
        content.InputHeight = srcH;
        content.OutputFrameRate.Numerator = static_cast<UINT>(m_fps);
        content.OutputFrameRate.Denominator = 1;
        content.OutputWidth = static_cast<UINT>(m_targetW);
        content.OutputHeight = static_cast<UINT>(m_targetH);
        content.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;

        if (FAILED(m_videoDevice->CreateVideoProcessorEnumerator(&content, &m_vpEnum)) || !m_vpEnum) return false;
        if (FAILED(m_videoDevice->CreateVideoProcessor(m_vpEnum, 0, &m_videoProc)) || !m_videoProc) return false;

        if (m_nv12Tex) {
            D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC ovDesc{};
            ovDesc.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
            m_videoDevice->CreateVideoProcessorOutputView(m_nv12Tex, m_vpEnum, &ovDesc, &m_nv12OutView);
        }
        if (m_bgraOutTex) {
            D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC ovDesc{};
            ovDesc.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
            m_videoDevice->CreateVideoProcessorOutputView(m_bgraOutTex, m_vpEnum, &ovDesc, &m_bgraOutView);
        }

        m_vpSrcW = srcW;
        m_vpSrcH = srcH;
        return true;
    }

    bool ProcessFrameToTarget(ID3D11Texture2D* srcTex, uint32_t srcW, uint32_t srcH,
                              ID3D11VideoProcessorOutputView*& outView, bool yuv) {
        if (!EnsureVideoProcessor(srcW, srcH)) return false;
        if (!outView) return false;

        D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC ivDesc{};
        ivDesc.FourCC = 0;
        ivDesc.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
        ID3D11VideoProcessorInputView* inView = nullptr;
        if (FAILED(m_videoDevice->CreateVideoProcessorInputView(srcTex, m_vpEnum, &ivDesc, &inView)) || !inView) {
            return false;
        }

        RECT srcRect{ 0, 0, static_cast<LONG>(srcW), static_cast<LONG>(srcH) };
        D3D11_VIDEO_PROCESSOR_STREAM stream{};
        stream.Enable = TRUE;
        stream.pInputSurface = inView;

        D3D11_VIDEO_PROCESSOR_COLOR_SPACE colorSpace{};
        colorSpace.YCbCr_Matrix = 1; // BT.709
        colorSpace.Nominal_Range = yuv ? D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_16_235
                                      : D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_0_255;
        m_videoContext->VideoProcessorSetOutputColorSpace(m_videoProc, &colorSpace);

        auto blit = [&](const RECT& source, const RECT& dest) {
            m_videoContext->VideoProcessorSetStreamSourceRect(m_videoProc, 0, TRUE, &source);
            m_videoContext->VideoProcessorSetStreamDestRect(m_videoProc, 0, TRUE, &dest);
            // Limit the background fill to this eye so it preserves the other eye.
            m_videoContext->VideoProcessorSetOutputTargetRect(m_videoProc, TRUE, &dest);
            return SUCCEEDED(m_videoContext->VideoProcessorBlt(m_videoProc, outView, 0, 1, &stream));
        };

        bool ok;
        if (m_sbsMode == SBS_PASSTHROUGH || m_sourceMode == SRC_STEAMVR) {
            RECT dstRect{ 0, 0, m_targetW, m_targetH };
            ok = blit(srcRect, dstRect);
        } else {
            // Mono -> SBS (Left eye + Right eye)
            LONG shiftPx = (m_sbsMode == SBS_FAKE_3D) ? static_cast<LONG>(srcW / 80) : 0;
            RECT leftSrc{ shiftPx, 0, static_cast<LONG>(srcW), static_cast<LONG>(srcH) };
            RECT rightSrc{ 0, 0, static_cast<LONG>(srcW) - shiftPx, static_cast<LONG>(srcH) };
            RECT leftDst{ 0, 0, m_targetW / 2, m_targetH };
            RECT rightDst{ m_targetW / 2, 0, m_targetW, m_targetH };

            ok = blit(leftSrc, leftDst) && blit(rightSrc, rightDst);
        }

        inView->Release();
        return ok;
    }

    int AcquireSourceTexture(ID3D11Texture2D** outTex, uint32_t* outW, uint32_t* outH, bool* outRelease, bool* outNewFrame) {
        *outRelease = false;
        *outNewFrame = false;

        if (m_sourceMode == SRC_STEAMVR) {
            if (!m_ctrlShm || !m_ctrlShm->driverActive) return -10;
            if (m_ctrlShm->sharedTextureHandle && !m_triedSteamAdapter &&
                (m_adapterLuid.LowPart != m_ctrlShm->adapterLuidLow || m_adapterLuid.HighPart != m_ctrlShm->adapterLuidHigh)) {
                m_triedSteamAdapter = true;
                ReleasePipeline();
                if (!BuildPipeline()) return -11;
            }
            if (m_hFrameEvent) {
                WaitForSingleObject(m_hFrameEvent, 4);
            }
            const uint64_t frameSeq = m_ctrlShm->driverFrameSeq;
            if (!frameSeq) return -11;
            if (m_ctrlShm->sharedTextureHandle != 0 && !m_ctrlShm->useCpuFrameCopy) {
                HANDLE h = reinterpret_cast<HANDLE>(static_cast<uintptr_t>(m_ctrlShm->sharedTextureHandle));
                if (h != m_cachedSharedHandle || !m_cachedSharedTex) {
                    SafeRelease(m_sharedKeyed);
                    SafeRelease(m_cachedSharedTex);
                    SafeRelease(m_localSteamTex);
                    m_cachedSharedHandle = h;
                    HRESULT hr = m_device->OpenSharedResource(h, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&m_cachedSharedTex));
                    if (FAILED(hr) && m_device1) {
                        hr = m_device1->OpenSharedResource1(h, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&m_cachedSharedTex));
                    }
                    if (SUCCEEDED(hr) && m_cachedSharedTex) {
                        D3D11_TEXTURE2D_DESC desc{};
                        m_cachedSharedTex->GetDesc(&desc);
                        desc.MiscFlags = 0;
                        hr = m_device->CreateTexture2D(&desc, nullptr, &m_localSteamTex);
                        if (SUCCEEDED(hr))
                            hr = m_cachedSharedTex->QueryInterface(__uuidof(IDXGIKeyedMutex), reinterpret_cast<void**>(&m_sharedKeyed));
                    }
                    if (FAILED(hr) || !m_sharedKeyed) {
                        SafeRelease(m_cachedSharedTex);
                        m_ctrlShm->useCpuFrameCopy = 1;
                    }
                }
                if (m_sharedKeyed) {
                    if (frameSeq == m_lastSteamFrameSeq || m_sharedKeyed->AcquireSync(0, 0) != S_OK) return -11;
                    m_context->CopyResource(m_localSteamTex, m_cachedSharedTex);
                    m_context->Flush();
                    m_sharedKeyed->ReleaseSync(0);
                    m_lastSteamFrameSeq = frameSeq;
                    D3D11_TEXTURE2D_DESC desc{};
                    m_localSteamTex->GetDesc(&desc);
                    *outTex = m_localSteamTex;
                    *outW = desc.Width;
                    *outH = desc.Height;
                    *outRelease = false;
                    *outNewFrame = true;
                    return 0;
                }
            }

            // CPU Shared Memory Fallback
            if (m_frameShm && m_ctrlShm->useCpuFrameCopy) {
                uint64_t seq = m_frameShm->frameSeq;
                if (!seq || (seq & 1) || seq == m_lastCpuFrameSeq) return -11;
                MemoryBarrier();
                uint32_t w = m_frameShm->width;
                uint32_t h = m_frameShm->height;
                auto format = static_cast<DXGI_FORMAT>(m_frameShm->format);
                if (!w || !h || w > AURAVR_MAX_FRAME_WIDTH || h > AURAVR_MAX_FRAME_HEIGHT || m_frameShm->stride != w * 4) return -11;
                if (format == DXGI_FORMAT_R8G8B8A8_UNORM_SRGB) format = DXGI_FORMAT_R8G8B8A8_UNORM;
                if (format == DXGI_FORMAT_B8G8R8A8_UNORM_SRGB) format = DXGI_FORMAT_B8G8R8A8_UNORM;
                if (format != DXGI_FORMAT_R8G8B8A8_UNORM && format != DXGI_FORMAT_B8G8R8A8_UNORM) return -11;
                EnsureUploadTexture(w, h, format);
                if (m_uploadTex) {
                    const uint8_t* src = reinterpret_cast<const uint8_t*>(m_frameShm) + sizeof(AuraVRFrameShmHeader);
                    m_cpuFrame.resize(static_cast<size_t>(w) * h * 4);
                    memcpy(m_cpuFrame.data(), src, m_cpuFrame.size());
                    MemoryBarrier();
                    if (seq != m_frameShm->frameSeq) return -11;
                    m_context->UpdateSubresource(m_uploadTex, 0, nullptr, m_cpuFrame.data(), w * 4, 0);
                    m_lastCpuFrameSeq = seq;
                    *outTex = m_uploadTex;
                    *outW = w;
                    *outH = h;
                    *outRelease = false;
                    *outNewFrame = true;
                    return 0;
                }
            }
            return -11;
        }

        if (m_sourceMode == SRC_DESKTOP) {
            if (!m_dupl) {
                // Fallback GDI monitor capture when DXGI DuplicateOutput is unavailable (e.g. session restrictions)
                int w = m_monW > 0 ? m_monW : GetSystemMetrics(SM_CXSCREEN);
                int h = m_monH > 0 ? m_monH : GetSystemMetrics(SM_CYSCREEN);
                EnsureWindowCaptureBuffer(w, h);
                if (!m_winDc || !m_winDibBits) return -12;
                HDC screenDc = GetDC(nullptr);
                BitBlt(m_winDc, 0, 0, w, h, screenDc, m_monLeft, m_monTop, SRCCOPY);
                ReleaseDC(nullptr, screenDc);
                EnsureUploadTexture(static_cast<uint32_t>(w), static_cast<uint32_t>(h));
                if (!m_uploadTex) return -12;
                m_context->UpdateSubresource(m_uploadTex, 0, nullptr, m_winDibBits, static_cast<UINT>(w * 4), 0);
                *outTex = m_uploadTex;
                *outW = static_cast<uint32_t>(w);
                *outH = static_cast<uint32_t>(h);
                *outRelease = false;
                *outNewFrame = true;
                return 0;
            }
            IDXGIResource* res = nullptr;
            DXGI_OUTDUPL_FRAME_INFO info{};
            HRESULT hr = m_dupl->AcquireNextFrame(std::min(16, 1000 / m_fps), &info, &res);
            if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
                if (m_lastDesktopTex) {
                    *outTex = m_lastDesktopTex;
                    *outW = m_lastDesktopW;
                    *outH = m_lastDesktopH;
                    *outRelease = false;
                    *outNewFrame = false;
                    return 0;
                }
                return -13;
            }
            if (hr == DXGI_ERROR_ACCESS_LOST) {
                SafeRelease(m_dupl);
                return -14;
            }
            if (FAILED(hr) || !res) return -15;

            ID3D11Texture2D* tex = nullptr;
            hr = res->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&tex));
            res->Release();
            if (FAILED(hr) || !tex) {
                m_dupl->ReleaseFrame();
                return -16;
            }
            D3D11_TEXTURE2D_DESC desc{};
            tex->GetDesc(&desc);
            if (!m_lastDesktopTex || m_lastDesktopW != desc.Width || m_lastDesktopH != desc.Height) {
                SafeRelease(m_lastDesktopTex);
                D3D11_TEXTURE2D_DESC cdesc = desc;
                cdesc.Usage = D3D11_USAGE_DEFAULT;
                cdesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
                cdesc.MiscFlags = 0;
                cdesc.CPUAccessFlags = 0;
                m_device->CreateTexture2D(&cdesc, nullptr, &m_lastDesktopTex);
                m_lastDesktopW = desc.Width;
                m_lastDesktopH = desc.Height;
            }
            if (m_lastDesktopTex) {
                m_context->CopyResource(m_lastDesktopTex, tex);
            }
            *outTex = tex;
            *outW = desc.Width;
            *outH = desc.Height;
            *outRelease = true;
            *outNewFrame = true;
            return 0;
        }

        if (m_sourceMode == SRC_WINDOW) {
            HWND hwnd = m_targetHwnd;
            if (!hwnd || !IsWindow(hwnd) || IsIconic(hwnd)) return -17;
            RECT rc{};
            GetClientRect(hwnd, &rc);
            int w = std::max(16, static_cast<int>(rc.right - rc.left));
            int h = std::max(16, static_cast<int>(rc.bottom - rc.top));
            EnsureWindowCaptureBuffer(w, h);
            if (!m_winDc || !m_winDibBits) return -17;

            if (!PrintWindow(hwnd, m_winDc, PW_RENDERFULLCONTENT)) {
                HDC srcDc = GetDC(hwnd);
                BOOL copied = srcDc && BitBlt(m_winDc, 0, 0, w, h, srcDc, 0, 0, SRCCOPY);
                ReleaseDC(hwnd, srcDc);
                if (!copied) return -17;
            }
            EnsureUploadTexture(static_cast<uint32_t>(w), static_cast<uint32_t>(h));
            if (m_uploadTex) {
                m_context->UpdateSubresource(m_uploadTex, 0, nullptr, m_winDibBits, static_cast<UINT>(w * 4), 0);
                *outTex = m_uploadTex;
                *outW = static_cast<uint32_t>(w);
                *outH = static_cast<uint32_t>(h);
                *outRelease = false;
                *outNewFrame = true;
                return 0;
            }
            return -18;
        }

        return -19;
    }

    void EnsureUploadTexture(uint32_t w, uint32_t h, DXGI_FORMAT format = DXGI_FORMAT_B8G8R8A8_UNORM) {
        if (m_uploadTex && m_uploadW == w && m_uploadH == h && m_uploadFormat == format) return;
        SafeRelease(m_uploadTex);
        D3D11_TEXTURE2D_DESC desc{};
        desc.Width = w;
        desc.Height = h;
        desc.MipLevels = 1;
        desc.ArraySize = 1;
        desc.Format = format;
        desc.SampleDesc.Count = 1;
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        if (SUCCEEDED(m_device->CreateTexture2D(&desc, nullptr, &m_uploadTex))) {
            m_uploadW = w;
            m_uploadH = h;
            m_uploadFormat = format;
        }
    }

    void EnsureWindowCaptureBuffer(int w, int h) {
        if (m_winDc && m_winW == w && m_winH == h) return;
        if (m_winBmp) { DeleteObject(m_winBmp); m_winBmp = nullptr; }
        if (m_winDc) { DeleteDC(m_winDc); m_winDc = nullptr; }
        m_winDibBits = nullptr;

        HDC screenDc = GetDC(nullptr);
        m_winDc = CreateCompatibleDC(screenDc);
        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = w;
        bmi.bmiHeader.biHeight = -h; // top-down
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        m_winBmp = CreateDIBSection(screenDc, &bmi, DIB_RGB_COLORS, &m_winDibBits, nullptr, 0);
        if (m_winDc && m_winBmp) {
            SelectObject(m_winDc, m_winBmp);
            m_winW = w;
            m_winH = h;
        }
        ReleaseDC(nullptr, screenDc);
    }

    HRESULT CreateH264SampleAllocator(IMFTransform* encoder, IMFDXGIDeviceManager* manager,
                                      IMFVideoSampleAllocatorEx** outAllocator) {
        IMFMediaType* type = nullptr;
        IMFAttributes* options = nullptr;
        IMFAttributes* inputAttributes = nullptr;
        IMFVideoSampleAllocatorEx* allocator = nullptr;
        HRESULT hr = encoder->GetInputCurrentType(0, &type);
        if (SUCCEEDED(hr)) {
            hr = MFCreateVideoSampleAllocatorEx(__uuidof(IMFVideoSampleAllocatorEx),
                                                reinterpret_cast<void**>(&allocator));
        }
        if (SUCCEEDED(hr)) hr = allocator->SetDirectXManager(manager);
        if (SUCCEEDED(hr)) hr = MFCreateAttributes(&options, 2);
        if (SUCCEEDED(hr)) {
            UINT32 bindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
            if (SUCCEEDED(encoder->GetInputStreamAttributes(0, &inputAttributes)) && inputAttributes) {
                UINT32 requiredFlags = 0;
                if (SUCCEEDED(inputAttributes->GetUINT32(MF_SA_D3D11_BINDFLAGS, &requiredFlags)))
                    bindFlags |= requiredFlags;
            }
            options->SetUINT32(MF_SA_D3D11_USAGE, D3D11_USAGE_DEFAULT);
            options->SetUINT32(MF_SA_D3D11_BINDFLAGS, bindFlags);
            hr = allocator->InitializeSampleAllocatorEx(3, 8, options, type);
        }
        SafeRelease(inputAttributes);
        SafeRelease(options);
        SafeRelease(type);
        if (FAILED(hr)) SafeRelease(allocator);
        *outAllocator = allocator;
        return hr;
    }

    bool InitH264Encoder() {
        MFT_REGISTER_TYPE_INFO inInfo{ MFMediaType_Video, MFVideoFormat_NV12 };
        MFT_REGISTER_TYPE_INFO outInfo{ MFMediaType_Video, MFVideoFormat_H264 };

        const UINT32 searchFlags[2] = {
            MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER,
            MFT_ENUM_FLAG_SYNCMFT | MFT_ENUM_FLAG_ASYNCMFT | MFT_ENUM_FLAG_SORTANDFILTER
        };

        for (int pass = 0; pass < 2; ++pass) {
            bool isHw = (pass == 0);
            IMFActivate** activates = nullptr;
            UINT32 count = 0;
            HRESULT hr = MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, searchFlags[pass], &inInfo, &outInfo, &activates, &count);
            if (FAILED(hr) || count == 0 || !activates) continue;

            for (UINT32 i = 0; i < count; ++i) {
                IMFTransform* candidate = nullptr;
                if (FAILED(activates[i]->ActivateObject(__uuidof(IMFTransform), reinterpret_cast<void**>(&candidate))) || !candidate) {
                    continue;
                }

                IMFAttributes* attrs = nullptr;
                bool d3dAware = false;
                bool isAsync = false;
                if (SUCCEEDED(candidate->GetAttributes(&attrs)) && attrs) {
                    UINT32 as = 0;
                    if (SUCCEEDED(attrs->GetUINT32(MF_TRANSFORM_ASYNC, &as)) && as) {
                        isAsync = true;
                        attrs->SetUINT32(MF_TRANSFORM_ASYNC_UNLOCK, TRUE);
                    }
                    UINT32 aw = 0;
                    if (SUCCEEDED(attrs->GetUINT32(MF_SA_D3D11_AWARE, &aw)) && aw) {
                        d3dAware = true;
                    }
                    attrs->Release();
                }

                IMFDXGIDeviceManager* mgr = nullptr;
                bool usingD3d = false;
                if (d3dAware && m_device) {
                    UINT resetToken = 0;
                    if (SUCCEEDED(MFCreateDXGIDeviceManager(&resetToken, &mgr)) && mgr) {
                        mgr->ResetDevice(m_device, resetToken);
                        if (SUCCEEDED(candidate->ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, reinterpret_cast<ULONG_PTR>(mgr)))) {
                            usingD3d = true;
                        }
                    }
                }

                ICodecAPI* capi = nullptr;
                candidate->QueryInterface(__uuidof(ICodecAPI), reinterpret_cast<void**>(&capi));
                if (capi) {
                    VARIANT v{};
                    v.vt = VT_BOOL; v.boolVal = VARIANT_TRUE;
                    capi->SetValue(&CODECAPI_AVLowLatencyMode, &v);

                    VariantInit(&v);
                    v.vt = VT_UI4; v.ulVal = eAVEncCommonRateControlMode_CBR;
                    capi->SetValue(&CODECAPI_AVEncCommonRateControlMode, &v);

                    VariantInit(&v);
                    v.vt = VT_UI4; v.ulVal = static_cast<ULONG>(m_bitrateBps);
                    capi->SetValue(&CODECAPI_AVEncCommonMeanBitRate, &v);

                    VariantInit(&v);
                    v.vt = VT_UI4; v.ulVal = static_cast<ULONG>(m_fps * 2);
                    capi->SetValue(&CODECAPI_AVEncMPVGOPSize, &v);

                    VariantInit(&v);
                    v.vt = VT_UI4; v.ulVal = 0;
                    capi->SetValue(&CODECAPI_AVEncMPVDefaultBPictureCount, &v);
                }

                auto tryConfigureTypes = [&](IMFTransform* mft) -> bool {
                    IMFMediaType* outType = nullptr;
                    MFCreateMediaType(&outType);
                    outType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
                    outType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
                    outType->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
                    outType->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
                    outType->SetUINT32(MF_MT_AVG_BITRATE, static_cast<UINT32>(m_bitrateBps));
                    outType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
                    MFSetAttributeSize(outType, MF_MT_FRAME_SIZE, static_cast<UINT32>(m_targetW), static_cast<UINT32>(m_targetH));
                    MFSetAttributeRatio(outType, MF_MT_FRAME_RATE, static_cast<UINT32>(m_fps), 1);
                    MFSetAttributeRatio(outType, MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
                    outType->SetUINT32(MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High);
                    HRESULT hrOut = mft->SetOutputType(0, outType, 0);
                    if (FAILED(hrOut)) {
                        outType->SetUINT32(MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_Main);
                        hrOut = mft->SetOutputType(0, outType, 0);
                    }
                    outType->Release();
                    if (FAILED(hrOut)) return false;

                    IMFMediaType* inType = nullptr;
                    MFCreateMediaType(&inType);
                    inType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
                    inType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
                    inType->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
                    inType->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
                    inType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
                    MFSetAttributeSize(inType, MF_MT_FRAME_SIZE, static_cast<UINT32>(m_targetW), static_cast<UINT32>(m_targetH));
                    MFSetAttributeRatio(inType, MF_MT_FRAME_RATE, static_cast<UINT32>(m_fps), 1);
                    MFSetAttributeRatio(inType, MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
                    HRESULT hrIn = mft->SetInputType(0, inType, 0);
                    inType->Release();
                    return SUCCEEDED(hrIn);
                };

                IMFVideoSampleAllocatorEx* allocator = nullptr;
                bool configured = tryConfigureTypes(candidate);
                if (configured && usingD3d)
                    configured = SUCCEEDED(CreateH264SampleAllocator(candidate, mgr, &allocator));
                if (!configured && usingD3d) {
                    // Retry with a CPU NV12 buffer if the selected encoder rejects our D3D11 device or sample pool.
                    candidate->ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, 0);
                    SafeRelease(mgr);
                    configured = tryConfigureTypes(candidate);
                }

                if (!configured) {
                    SafeRelease(capi);
                    SafeRelease(mgr);
                    candidate->Release();
                    continue;
                }

                if (FAILED(candidate->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)) ||
                    FAILED(candidate->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0))) {
                    SafeRelease(allocator);
                    SafeRelease(capi);
                    SafeRelease(mgr);
                    candidate->Release();
                    continue;
                }

                WCHAR friendlyName[128]{};
                UINT32 nameLen = 0;
                activates[i]->GetString(MFT_FRIENDLY_NAME_Attribute, friendlyName, 128, &nameLen);
                char utf8Name[128]{};
                WideCharToMultiByte(CP_UTF8, 0, friendlyName, -1, utf8Name, sizeof(utf8Name), nullptr, nullptr);

                m_h264Mft = candidate;
                m_codecApi = capi;
                m_dxgiMgr = mgr;
                m_h264SampleAllocator = allocator;
                m_isAsyncMft = isAsync;
                m_asyncNeedInputCount = 0;
                m_asyncHaveOutputCount = 0;
                SafeRelease(m_eventGen);
                if (isAsync) {
                    m_h264Mft->QueryInterface(__uuidof(IMFMediaEventGenerator), reinterpret_cast<void**>(&m_eventGen));
                }
                m_encoderName = utf8Name[0] ? utf8Name : (isHw ? "Hardware H264 MFT" : "Software H264 MFT");
                m_isHardwareEncoder = isHw;

                m_spsPps.clear();
                IMFMediaType* curOut = nullptr;
                if (SUCCEEDED(m_h264Mft->GetOutputCurrentType(0, &curOut)) && curOut) {
                    UINT32 blobSize = 0;
                    if (SUCCEEDED(curOut->GetBlobSize(MF_MT_MPEG_SEQUENCE_HEADER, &blobSize)) && blobSize > 0 && blobSize < 4096) {
                        m_spsPps.resize(blobSize);
                        curOut->GetBlob(MF_MT_MPEG_SEQUENCE_HEADER, m_spsPps.data(), blobSize, &blobSize);
                    }
                    curOut->Release();
                }

                m_h264SampleIndex = 0;
                m_forceKeyFrame.store(true);

                for (UINT32 j = 0; j < count; ++j) activates[j]->Release();
                CoTaskMemFree(activates);
                return true;
            }

            for (UINT32 j = 0; j < count; ++j) activates[j]->Release();
            CoTaskMemFree(activates);
        }

        m_encoderName = "WIC JPEG (No H264 MFT)";
        m_isHardwareEncoder = false;
        return false;
    }

    HRESULT CreateH264InputSample(IMFSample** outSample) {
        IMFMediaBuffer* buffer = nullptr;
        HRESULT hr;
        if (m_h264SampleAllocator) {
            // The pool recycles a texture only after the encoder releases the sample.
            hr = m_h264SampleAllocator->AllocateSample(outSample);
            if (FAILED(hr)) return hr;
            IMFDXGIBuffer* dxgiBuffer = nullptr;
            ID3D11Texture2D* texture = nullptr;
            UINT subresource = 0;
            hr = (*outSample)->GetBufferByIndex(0, &buffer);
            if (SUCCEEDED(hr))
                hr = buffer->QueryInterface(__uuidof(IMFDXGIBuffer), reinterpret_cast<void**>(&dxgiBuffer));
            if (SUCCEEDED(hr))
                hr = dxgiBuffer->GetResource(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&texture));
            if (SUCCEEDED(hr)) hr = dxgiBuffer->GetSubresourceIndex(&subresource);
            if (SUCCEEDED(hr)) {
                m_context->CopySubresourceRegion(texture, subresource, 0, 0, 0, m_nv12Tex, 0, nullptr);
                m_context->Flush();
            }
            SafeRelease(texture);
            SafeRelease(dxgiBuffer);
        } else {
            if (!m_nv12Staging) return E_FAIL;
            const DWORD size = static_cast<DWORD>(m_targetW * m_targetH * 3 / 2);
            hr = MFCreateMemoryBuffer(size, &buffer);
            if (FAILED(hr)) return hr;
            BYTE* target = nullptr;
            hr = buffer->Lock(&target, nullptr, nullptr);
            if (SUCCEEDED(hr)) {
                m_context->CopyResource(m_nv12Staging, m_nv12Tex);
                D3D11_MAPPED_SUBRESOURCE mapped{};
                hr = m_context->Map(m_nv12Staging, 0, D3D11_MAP_READ, 0, &mapped);
                if (SUCCEEDED(hr)) {
                    const uint8_t* source = static_cast<const uint8_t*>(mapped.pData);
                    const int rows = m_targetH + m_targetH / 2;
                    for (int y = 0; y < rows; ++y)
                        memcpy(target + y * m_targetW, source + y * mapped.RowPitch, m_targetW);
                    m_context->Unmap(m_nv12Staging, 0);
                }
                buffer->Unlock();
            }
            if (SUCCEEDED(hr)) hr = buffer->SetCurrentLength(size);
            if (SUCCEEDED(hr)) hr = MFCreateSample(outSample);
            if (SUCCEEDED(hr)) hr = (*outSample)->AddBuffer(buffer);
        }
        SafeRelease(buffer);
        if (FAILED(hr)) SafeRelease(*outSample);
        return hr;
    }

    void DrainH264Events() {
        IMFMediaEvent* event = nullptr;
        while (SUCCEEDED(m_eventGen->GetEvent(MF_EVENT_FLAG_NO_WAIT, &event)) && event) {
            MediaEventType type = MEUnknown;
            event->GetType(&type);
            event->Release();
            if (type == METransformNeedInput) ++m_asyncNeedInputCount;
            if (type == METransformHaveOutput) ++m_asyncHaveOutputCount;
        }
    }

    int EncodeH264(uint8_t* outBuf, int maxOutBytes, int* outBytes, int* outIsKey) {
        if (!m_h264Mft || !m_nv12Tex) return -1;

        const bool async = m_isAsyncMft && m_eventGen;
        if (async) {
            DrainH264Events();
            for (int waitMs = 0; waitMs < 20 && m_asyncNeedInputCount == 0 && m_asyncHaveOutputCount == 0; ++waitMs) {
                m_frameTimer.Wait(10000);
                DrainH264Events();
            }
        }

        if (!async || m_asyncNeedInputCount > 0) {
            IMFSample* sample = nullptr;
            HRESULT input = CreateH264InputSample(&sample);
            if (SUCCEEDED(input)) {
                const LONGLONG duration = 10000000LL / m_fps;
                sample->SetSampleTime(static_cast<LONGLONG>(m_h264SampleIndex) * duration);
                sample->SetSampleDuration(duration);
                const bool forceKeyFrame = m_forceKeyFrame.exchange(false);
                if (forceKeyFrame && m_codecApi) {
                    VARIANT request{};
                    request.vt = VT_UI4;
                    request.ulVal = 1;
                    m_codecApi->SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &request);
                }
                input = m_h264Mft->ProcessInput(0, sample, 0);
                sample->Release();
                if (SUCCEEDED(input)) {
                    ++m_h264SampleIndex;
                    if (async) --m_asyncNeedInputCount;
                } else {
                    if (forceKeyFrame) m_forceKeyFrame.store(true);
                    if (input != MF_E_NOTACCEPTING) return -3;
                }
            } else if (input != MF_E_SAMPLEALLOCATOR_EMPTY) {
                return -2;
            }
        }

        if (async) {
            DrainH264Events();
            for (int waitMs = 0; waitMs < 25 && m_asyncHaveOutputCount == 0; ++waitMs) {
                m_frameTimer.Wait(10000);
                DrainH264Events();
            }
            if (!m_asyncHaveOutputCount) return 0;
            --m_asyncHaveOutputCount;
        }

        // Drain output
        MFT_OUTPUT_STREAM_INFO osi{};
        m_h264Mft->GetOutputStreamInfo(0, &osi);
        bool mftProvidesSamples = (osi.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES)) != 0;

        IMFSample* outSample = nullptr;
        IMFMediaBuffer* outMftBuf = nullptr;
        if (!mftProvidesSamples) {
            MFCreateSample(&outSample);
            DWORD bufSz = osi.cbSize > 0 ? osi.cbSize : static_cast<DWORD>(m_targetW * m_targetH * 2);
            MFCreateMemoryBuffer(bufSz, &outMftBuf);
            outSample->AddBuffer(outMftBuf);
        }

        MFT_OUTPUT_DATA_BUFFER odb{};
        odb.dwStreamID = 0;
        odb.pSample = outSample;
        DWORD status = 0;

        HRESULT hr = m_h264Mft->ProcessOutput(0, 1, &odb, &status);
        if (hr == MF_E_TRANSFORM_STREAM_CHANGE) {
            IMFMediaType* newType = nullptr;
            if (SUCCEEDED(m_h264Mft->GetOutputAvailableType(0, 0, &newType)) && newType) {
                m_h264Mft->SetOutputType(0, newType, 0);
                newType->Release();
            }
            if (odb.pSample) odb.pSample->Release();
            if (outMftBuf) outMftBuf->Release();
            return 0;
        }
        if (hr == MF_E_TRANSFORM_NEED_MORE_INPUT) {
            if (odb.pSample) odb.pSample->Release();
            if (outMftBuf) outMftBuf->Release();
            return 0;
        }
        if (FAILED(hr) || !odb.pSample) {
            if (odb.pSample) odb.pSample->Release();
            if (outMftBuf) outMftBuf->Release();
            return -4;
        }

        IMFMediaBuffer* contiguous = nullptr;
        odb.pSample->ConvertToContiguousBuffer(&contiguous);
        int written = 0;
        if (contiguous) {
            BYTE* ptr = nullptr;
            DWORD len = 0;
            if (SUCCEEDED(contiguous->Lock(&ptr, nullptr, &len)) && len > 0) {
                bool hasSps = false;
                bool hasIdr = false;
                ScanAnnexBNals(ptr, len, &hasSps, &hasIdr);
                if (hasSps && m_spsPps.empty()) {
                    ExtractSpsPps(ptr, len, m_spsPps);
                }

                bool isKey = hasIdr;
                if (outIsKey) *outIsKey = isKey ? 1 : 0;

                int offset = 0;
                if (isKey && !hasSps && !m_spsPps.empty() && static_cast<int>(m_spsPps.size() + len) <= maxOutBytes) {
                    memcpy(outBuf, m_spsPps.data(), m_spsPps.size());
                    offset = static_cast<int>(m_spsPps.size());
                }
                if (offset + static_cast<int>(len) <= maxOutBytes) {
                    memcpy(outBuf + offset, ptr, len);
                    written = offset + static_cast<int>(len);
                }
                contiguous->Unlock();
            }
            contiguous->Release();
        }
        if (odb.pSample) odb.pSample->Release();
        if (outMftBuf) outMftBuf->Release();
        if (odb.pEvents) odb.pEvents->Release();

        *outBytes = written;
        return written > 0 ? 0 : -4;
    }

    static void ScanAnnexBNals(const uint8_t* data, DWORD len, bool* hasSps, bool* hasIdr) {
        for (DWORD i = 0; i + 4 < len; ++i) {
            if (data[i] == 0 && data[i + 1] == 0) {
                DWORD scLen = 0;
                if (data[i + 2] == 1) scLen = 3;
                else if (data[i + 2] == 0 && i + 4 < len && data[i + 3] == 1) scLen = 4;
                if (scLen > 0 && i + scLen < len) {
                    uint8_t nalType = data[i + scLen] & 0x1F;
                    if (nalType == 7) *hasSps = true;
                    if (nalType == 5) *hasIdr = true;
                    i += scLen;
                }
            }
        }
    }

    static void ExtractSpsPps(const uint8_t* data, DWORD len, std::vector<uint8_t>& out) {
        out.clear();
        for (DWORD i = 0; i + 4 < len; ++i) {
            DWORD scLen = 0;
            if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) scLen = 3;
            else if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) scLen = 4;
            if (scLen > 0 && i + scLen < len) {
                uint8_t nalType = data[i + scLen] & 0x1F;
                if (nalType == 7 || nalType == 8) {
                    DWORD j = i + scLen;
                    while (j + 3 < len) {
                        if (data[j] == 0 && data[j + 1] == 0 && (data[j + 2] == 1 || (data[j + 2] == 0 && data[j + 3] == 1))) break;
                        j++;
                    }
                    if (j + 3 >= len) j = len;
                    out.insert(out.end(), data + i, data + j);
                    i = j - 1;
                }
            }
        }
    }

    int EncodeJpeg(uint8_t* outBuf, int maxOutBytes, int* outBytes) {
        if (!m_wicFactory || !m_bgraOutTex || !m_bgraStaging) return -1;
        m_context->CopyResource(m_bgraStaging, m_bgraOutTex);
        D3D11_MAPPED_SUBRESOURCE mapped{};
        if (FAILED(m_context->Map(m_bgraStaging, 0, D3D11_MAP_READ, 0, &mapped))) return -2;

        IStream* stream = nullptr;
        IWICBitmapEncoder* encoder = nullptr;
        IWICBitmapFrameEncode* frame = nullptr;
        IWICBitmap* bitmap = nullptr;
        IWICFormatConverter* converter = nullptr;
        IPropertyBag2* props = nullptr;

        HRESULT hr = CreateStreamOnHGlobal(nullptr, TRUE, &stream);
        if (SUCCEEDED(hr)) hr = m_wicFactory->CreateEncoder(GUID_ContainerFormatJpeg, nullptr, &encoder);
        if (SUCCEEDED(hr)) hr = encoder->Initialize(stream, WICBitmapEncoderNoCache);
        if (SUCCEEDED(hr)) hr = encoder->CreateNewFrame(&frame, &props);
        if (SUCCEEDED(hr) && props) {
            PROPBAG2 opt{};
            opt.pstrName = const_cast<LPOLESTR>(L"ImageQuality");
            VARIANT var{};
            var.vt = VT_R4;
            var.fltVal = static_cast<float>(m_jpegQuality) / 100.0f;
            props->Write(1, &opt, &var);
        }
        if (SUCCEEDED(hr)) hr = frame->Initialize(props);
        if (SUCCEEDED(hr)) hr = frame->SetSize(static_cast<UINT>(m_targetW), static_cast<UINT>(m_targetH));
        WICPixelFormatGUID fmt = GUID_WICPixelFormat24bppBGR;
        if (SUCCEEDED(hr)) hr = frame->SetPixelFormat(&fmt);
        if (SUCCEEDED(hr)) hr = m_wicFactory->CreateBitmapFromMemory(
            static_cast<UINT>(m_targetW), static_cast<UINT>(m_targetH), GUID_WICPixelFormat32bppBGRA,
            mapped.RowPitch, mapped.RowPitch * static_cast<UINT>(m_targetH), static_cast<BYTE*>(mapped.pData), &bitmap);
        if (SUCCEEDED(hr)) hr = m_wicFactory->CreateFormatConverter(&converter);
        if (SUCCEEDED(hr)) hr = converter->Initialize(bitmap, fmt, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom);
        if (SUCCEEDED(hr)) hr = frame->WriteSource(converter, nullptr);
        SafeRelease(converter);
        SafeRelease(bitmap);
        m_context->Unmap(m_bgraStaging, 0);

        if (SUCCEEDED(hr)) hr = frame->Commit();
        if (SUCCEEDED(hr)) hr = encoder->Commit();

        int written = 0;
        if (SUCCEEDED(hr)) {
            STATSTG stat{};
            if (SUCCEEDED(stream->Stat(&stat, STATFLAG_NONAME)) && stat.cbSize.QuadPart <= static_cast<ULONGLONG>(maxOutBytes)) {
                LARGE_INTEGER start{};
                ULONG read = 0;
                if (SUCCEEDED(stream->Seek(start, STREAM_SEEK_SET, nullptr)) &&
                    SUCCEEDED(stream->Read(outBuf, stat.cbSize.LowPart, &read)) && read == stat.cbSize.LowPart) {
                    written = static_cast<int>(read);
                }
            }
        }

        SafeRelease(props);
        SafeRelease(frame);
        SafeRelease(encoder);
        SafeRelease(stream);
        *outBytes = written;
        return SUCCEEDED(hr) && written > 0 ? 0 : -3;
    }

    void ReleaseH264Encoder() {
        if (m_h264Mft) {
            m_h264Mft->ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0);
            m_h264Mft->ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING, 0);
        }
        SafeRelease(m_codecApi);
        SafeRelease(m_eventGen);
        SafeRelease(m_h264Mft);
        if (m_h264SampleAllocator) m_h264SampleAllocator->UninitializeSampleAllocator();
        SafeRelease(m_h264SampleAllocator);
        SafeRelease(m_dxgiMgr);
        m_isAsyncMft = false;
        m_asyncNeedInputCount = 0;
        m_asyncHaveOutputCount = 0;
        m_spsPps.clear();
    }

    void ReleasePipeline() {
        ReleaseH264Encoder();
        SafeRelease(m_nv12OutView);
        SafeRelease(m_bgraOutView);
        SafeRelease(m_videoProc);
        SafeRelease(m_vpEnum);

        SafeRelease(m_nv12Staging);
        SafeRelease(m_nv12Tex);
        SafeRelease(m_bgraStaging);
        SafeRelease(m_bgraOutTex);
        SafeRelease(m_uploadTex);
        SafeRelease(m_sharedKeyed);
        SafeRelease(m_localSteamTex);
        SafeRelease(m_cachedSharedTex);
        m_cachedSharedHandle = nullptr;
        m_lastSteamFrameSeq = 0;
        m_lastCpuFrameSeq = 0;
        SafeRelease(m_lastDesktopTex);
        SafeRelease(m_dupl);

        if (m_winBmp) { DeleteObject(m_winBmp); m_winBmp = nullptr; }
        if (m_winDc) { DeleteDC(m_winDc); m_winDc = nullptr; }
        m_winDibBits = nullptr;

        SafeRelease(m_videoContext);
        SafeRelease(m_videoDevice);
        SafeRelease(m_device1);
        SafeRelease(m_context);
        SafeRelease(m_device);
    }

    std::mutex m_mutex;
    std::mutex m_ipcMutex;
    bool m_initialized = false;
    bool m_comInit = false;

    int m_sourceMode = SRC_STEAMVR;
    int m_monitorIndex = 0;
    HWND m_targetHwnd = nullptr;
    int m_targetW = 2560;
    int m_targetH = 1440;
    int m_fps = 60;
    FrameTimer m_frameTimer;
    int m_bitrateBps = 80000000;
    int m_sbsMode = SBS_PASSTHROUGH;
    int m_useH264 = 1;
    int m_jpegQuality = 85;

    HANDLE m_hCtrlMap = nullptr;
    AuraVRControlShm* m_ctrlShm = nullptr;
    LARGE_INTEGER m_poseClock{};
    HANDLE m_hPoseKinematicsMap = nullptr;
    AuraVRPoseKinematicsShm* m_poseKinematicsShm = nullptr;
    HANDLE m_hFrameMap = nullptr;
    AuraVRFrameShmHeader* m_frameShm = nullptr;
    HANDLE m_hFrameEvent = nullptr;
    HANDLE m_hHandsMap = nullptr;
    AuraVRHandsShm* m_handsShm = nullptr;

    ID3D11Device* m_device = nullptr;
    ID3D11Device1* m_device1 = nullptr;
    ID3D11DeviceContext* m_context = nullptr;
    ID3D11VideoDevice* m_videoDevice = nullptr;
    ID3D11VideoContext* m_videoContext = nullptr;
    ID3D11VideoProcessorEnumerator* m_vpEnum = nullptr;
    ID3D11VideoProcessor* m_videoProc = nullptr;
    uint32_t m_vpSrcW = 0, m_vpSrcH = 0;

    ID3D11Texture2D* m_nv12Tex = nullptr;
    ID3D11Texture2D* m_nv12Staging = nullptr;
    ID3D11VideoProcessorOutputView* m_nv12OutView = nullptr;

    ID3D11Texture2D* m_bgraOutTex = nullptr;
    ID3D11Texture2D* m_bgraStaging = nullptr;
    ID3D11VideoProcessorOutputView* m_bgraOutView = nullptr;

    IDXGIOutputDuplication* m_dupl = nullptr;
    ID3D11Texture2D* m_lastDesktopTex = nullptr;
    uint32_t m_lastDesktopW = 0, m_lastDesktopH = 0;
    int m_monLeft = 0, m_monTop = 0, m_monW = 0, m_monH = 0;

    ID3D11Texture2D* m_cachedSharedTex = nullptr;
    ID3D11Texture2D* m_localSteamTex = nullptr;
    IDXGIKeyedMutex* m_sharedKeyed = nullptr;
    HANDLE m_cachedSharedHandle = nullptr;
    LUID m_adapterLuid{};
    bool m_triedSteamAdapter = false;
    uint64_t m_lastSteamFrameSeq = 0;
    uint64_t m_lastCpuFrameSeq = 0;
    std::vector<uint8_t> m_cpuFrame;
    ID3D11Texture2D* m_uploadTex = nullptr;
    uint32_t m_uploadW = 0, m_uploadH = 0;
    DXGI_FORMAT m_uploadFormat = DXGI_FORMAT_UNKNOWN;

    HDC m_winDc = nullptr;
    HBITMAP m_winBmp = nullptr;
    void* m_winDibBits = nullptr;
    int m_winW = 0, m_winH = 0;

    IMFTransform* m_h264Mft = nullptr;
    IMFMediaEventGenerator* m_eventGen = nullptr;
    ICodecAPI* m_codecApi = nullptr;
    IMFDXGIDeviceManager* m_dxgiMgr = nullptr;
    IMFVideoSampleAllocatorEx* m_h264SampleAllocator = nullptr;
    bool m_isAsyncMft = false;
    int m_asyncNeedInputCount = 0;
    int m_asyncHaveOutputCount = 0;
    std::atomic<bool> m_forceKeyFrame{true};
    bool m_isHardwareEncoder = false;
    std::string m_encoderName = "None";
    std::vector<uint8_t> m_spsPps;
    uint64_t m_h264SampleIndex = 0;

    IWICImagingFactory* m_wicFactory = nullptr;
};

static NativeEngine g_engine;

extern "C" {
__declspec(dllexport) int AuraVR_Init() {
    return g_engine.Init() ? 1 : 0;
}

__declspec(dllexport) void AuraVR_Shutdown() {
    g_engine.Shutdown();
}

__declspec(dllexport) int AuraVR_EnumMonitors(NativeMonitorInfo* outList, int maxCount) {
    return g_engine.EnumMonitors(outList, maxCount);
}

__declspec(dllexport) int AuraVR_Configure(int sourceMode, int monitorIndex, uint64_t targetHwnd,
                                             int targetW, int targetH, int fps, int bitrateBps,
                                             int sbsMode, int useH264, int jpegQuality,
                                             float ipdMeters, float fovDegrees, float renderScale) {
    return g_engine.Configure(sourceMode, monitorIndex, targetHwnd, targetW, targetH, fps,
                              bitrateBps, sbsMode, useH264, jpegQuality, ipdMeters, fovDegrees, renderScale) ? 1 : 0;
}

__declspec(dllexport) void AuraVR_UpdatePose(double qx, double qy, double qz, double qw,
                                             double px, double py, double pz,
                                             double avx, double avy, double avz) {
    g_engine.UpdatePose(qx, qy, qz, qw, px, py, pz, avx, avy, avz);
}

__declspec(dllexport) void AuraVR_UpdatePoseAt(double qx, double qy, double qz, double qw,
                                               double px, double py, double pz,
                                               double avx, double avy, double avz,
                                               double vx, double vy, double vz, uint32_t sampleAgeMicros) {
    const double velocity[3]{vx, vy, vz};
    g_engine.UpdatePose(qx, qy, qz, qw, px, py, pz, avx, avy, avz, velocity, sampleAgeMicros);
}

__declspec(dllexport) void AuraVR_ForceKeyFrame() {
    g_engine.ForceKeyFrame();
}

__declspec(dllexport) void AuraVR_UpdateHands(uint32_t enabled, const AuraVRHandState* left, const AuraVRHandState* right) {
    if (left && right) g_engine.UpdateHands(enabled, *left, *right);
}

__declspec(dllexport) void AuraVR_UpdateHandsAt(uint32_t enabled, const AuraVRHandState* left, const AuraVRHandState* right, uint32_t ageMs) {
    if (left && right) g_engine.UpdateHands(enabled, *left, *right, ageMs);
}

__declspec(dllexport) void AuraVR_WaitFrameInterval(LONGLONG ticks) {
    g_engine.WaitFrameInterval(ticks);
}

__declspec(dllexport) void AuraVR_GetDriverStatus(NativeDriverStatus* outStatus) {
    g_engine.GetDriverStatus(outStatus);
}

__declspec(dllexport) int AuraVR_CaptureAndEncode(uint8_t* outBuf, int maxOutBytes, int* outBytes,
                                                    int* outIsKey, int* outCodec, int* outWidth, int* outHeight,
                                                    char* outInfo, int maxInfoLen) {
    return g_engine.CaptureAndEncode(outBuf, maxOutBytes, outBytes, outIsKey, outCodec, outWidth, outHeight, outInfo, maxInfoLen);
}
}
