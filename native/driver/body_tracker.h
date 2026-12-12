#pragma once

#include "auravr_hands.h"

// Matches BodyPublisher in Windows. The first two joints feed the existing controllers.
struct AuraBodyJoint {
    uint32_t valid;
    float x, y, z, qx, qy, qz, qw;
};
struct AuraBodyFrame {
    uint64_t sequence, timestampQpc;
    uint32_t enabled, reserved;
    AuraBodyJoint joints[9];
};
static_assert(sizeof(AuraBodyFrame) == 312, "Body IPC layout changed");

class AuraBodyTracker final : public vr::ITrackedDeviceServerDriver {
public:
    AuraBodyTracker() {
        PatchVTableSlot(this, m_vtable, 6, 5, reinterpret_cast<void*>(&GetPoseMsvc));
    }

    bool Register(const char* role) {
        if (m_added) return true;
        m_role = role;
        std::snprintf(m_serial, sizeof(m_serial), "AURAVR-%s", role);
        m_added = vr::VRServerDriverHost()->TrackedDeviceAdded(m_serial, vr::TrackedDeviceClass_GenericTracker, this);
        return m_added;
    }

    vr::EVRInitError Activate(uint32_t id) override {
        auto* props = vr::VRProperties();
        const auto handle = props->TrackedDeviceToPropertyContainer(id);
        char type[64], profile[128];
        std::snprintf(type, sizeof(type), "vive_tracker_%s", m_role);
        std::snprintf(profile, sizeof(profile), "{htc}/input/tracker/%s_profile.json", type);
        props->SetStringProperty(handle, vr::Prop_ManufacturerName_String, "AuraVR");
        props->SetStringProperty(handle, vr::Prop_ModelNumber_String, m_serial);
        props->SetStringProperty(handle, vr::Prop_SerialNumber_String, m_serial);
        props->SetStringProperty(handle, vr::Prop_ControllerType_String, type);
        props->SetStringProperty(handle, vr::Prop_InputProfilePath_String, profile);
        props->SetInt32Property(handle, vr::Prop_ControllerRoleHint_Int32, vr::TrackedControllerRole_OptOut);
        m_id = id;
        return vr::VRInitError_None;
    }

    void Deactivate() override { m_id = vr::k_unTrackedDeviceIndexInvalid; }
    void EnterStandby() override {}
    void* GetComponent(const char*) override { return nullptr; }
    void DebugRequest(const char*, char* out, uint32_t size) override { if (size) out[0] = 0; }
    vr::DriverPose_t GetPose() override {
        std::lock_guard<std::mutex> lock(m_mutex);
        return m_pose;
    }

    void Publish(const AuraBodyJoint& joint, bool connected, bool fresh) {
        const auto id = m_id.load();
        if (id == vr::k_unTrackedDeviceIndexInvalid) return;
        vr::DriverPose_t next{};
        next.qWorldFromDriverRotation.w = next.qDriverFromHeadRotation.w = next.qRotation.w = 1;
        next.deviceIsConnected = connected;
        next.poseIsValid = connected && fresh && joint.valid;
        next.result = next.poseIsValid ? vr::TrackingResult_Running_OK : vr::TrackingResult_Running_OutOfRange;
        if (next.poseIsValid) {
            next.vecPosition[0] = joint.x;
            next.vecPosition[1] = joint.y;
            next.vecPosition[2] = joint.z;
            next.qRotation = {joint.qw, joint.qx, joint.qy, joint.qz};
        }
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            if (!next.poseIsValid && !m_pose.poseIsValid && m_pose.deviceIsConnected == connected) return;
            m_pose = next;
        }
        vr::VRServerDriverHost()->TrackedDevicePoseUpdated(id, next, sizeof(next));
    }

    void Reset() {
        Deactivate();
        m_added = false;
        std::lock_guard<std::mutex> lock(m_mutex);
        m_pose = {};
    }

private:
    static vr::DriverPose_t* GetPoseMsvc(void* self, vr::DriverPose_t* out) {
        *out = static_cast<AuraBodyTracker*>(self)->AuraBodyTracker::GetPose();
        return out;
    }
    const char* m_role = nullptr;
    char m_serial[64]{};
    bool m_added = false;
    void* m_vtable[6]{};
    std::atomic<uint32_t> m_id{vr::k_unTrackedDeviceIndexInvalid};
    std::mutex m_mutex;
    vr::DriverPose_t m_pose{};
};

class AuraBodyDevices {
public:
    void Init() {
        m_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(AuraBodyFrame),
            L"Local\\AuraVR_Body_v1");
        if (m_map) m_view = static_cast<const AuraBodyFrame*>(MapViewOfFile(m_map, FILE_MAP_READ, 0, 0, sizeof(AuraBodyFrame)));
    }

    void Cleanup() {
        if (m_view) UnmapViewOfFile(m_view);
        if (m_map) CloseHandle(m_map);
        m_view = nullptr;
        m_map = nullptr;
        m_frame = {};
        for (auto& tracker : m_trackers) tracker.Reset();
    }

    void Update(LONGLONG now, double frequency) {
        if (!m_view) return;
        const volatile uint64_t* sequence = &m_view->sequence;
        const auto seq = *sequence;
        if (!(seq & 1) && seq != m_frame.sequence) {
            MemoryBarrier();
            const auto snapshot = *m_view;
            MemoryBarrier();
            if (*sequence == seq) m_frame = snapshot;
        }
        sampleTime = m_frame.timestampQpc / frequency;
        age = now / frequency - sampleTime;
        connected = m_frame.enabled && age >= 0 && age < 2;
        fresh = connected && age < .30;
        static constexpr const char* roles[] = {"waist", "left_elbow", "right_elbow",
            "left_knee", "right_knee", "left_foot", "right_foot"};
        for (size_t i = 0; i < std::size(roles); ++i) {
            const auto& joint = m_frame.joints[i + 2];
            if (fresh && joint.valid) m_trackers[i].Register(roles[i]);
            m_trackers[i].Publish(joint, connected, fresh);
        }
    }

    AuraVRHandState Wrist(size_t side) const {
        const auto& j = m_frame.joints[side];
        if (!fresh || !j.valid) return {};
        return {AURAVR_HAND_TRACKED, j.x, j.y, j.z, j.qx, j.qy, j.qz, j.qw, 0, 0};
    }

    bool connected = false, fresh = false;
    double age = 0, sampleTime = 0;
private:
    HANDLE m_map = nullptr;
    const AuraBodyFrame* m_view = nullptr;
    AuraBodyFrame m_frame{};
    AuraBodyTracker m_trackers[7];
};
