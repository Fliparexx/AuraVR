#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <mutex>
#include "openvr_driver.h"
#include "auravr_hands.h"

class AuraHandController : public vr::ITrackedDeviceServerDriver {
public:
    explicit AuraHandController(bool left) : m_left(left) {
        PatchVTableSlot(this, m_vtable, 6, 5, reinterpret_cast<void*>(&GetPoseMsvc));
    }

    vr::EVRInitError Activate(uint32_t id) override {
        auto* properties = vr::VRProperties();
        const auto container = properties->TrackedDeviceToPropertyContainer(id);
        properties->SetStringProperty(container, vr::Prop_ModelNumber_String, m_left ? "AuraVR Mano izquierda" : "AuraVR Mano derecha");
        properties->SetStringProperty(container, vr::Prop_ManufacturerName_String, "AuraVR");
        properties->SetStringProperty(container, vr::Prop_ControllerType_String, "auravr_hand");
        properties->SetStringProperty(container, vr::Prop_InputProfilePath_String, "{auravr}/input/auravr_hand_profile.json");
        properties->SetInt32Property(container, vr::Prop_ControllerRoleHint_Int32,
            m_left ? vr::TrackedControllerRole_LeftHand : vr::TrackedControllerRole_RightHand);

        auto* input = vr::VRDriverInput();
        const std::pair<const char*, uint32_t> buttons[] = {
            {"/input/trigger/click", AURAVR_HAND_TRIGGER},
            {"/input/trigger/touch", AURAVR_HAND_TRIGGER},
            {"/input/grip/click", AURAVR_HAND_GRIP},
            {"/input/grip/touch", AURAVR_HAND_GRIP},
            {m_left ? "/input/x/click" : "/input/a/click", AURAVR_HAND_PRIMARY},
            {m_left ? "/input/x/touch" : "/input/a/touch", AURAVR_HAND_PRIMARY},
            {m_left ? "/input/y/click" : "/input/b/click", AURAVR_HAND_SECONDARY},
            {m_left ? "/input/y/touch" : "/input/b/touch", AURAVR_HAND_SECONDARY},
            {"/input/joystick/touch", AURAVR_HAND_STICK},
            {"/input/joystick/click", AURAVR_HAND_STICK_CLICK},
            {m_left ? "/input/application_menu/click" : "/input/system/click", m_left ? AURAVR_HAND_MENU : AURAVR_HAND_SYSTEM},
            {"/input/thumbrest/touch", AURAVR_HAND_THUMBREST}
        };
        static_assert(std::size(buttons) == std::tuple_size<decltype(m_buttons)>::value);
        for (size_t i = 0; i < std::size(buttons); ++i) {
            m_buttons[i] = {0, buttons[i].second};
            input->CreateBooleanComponent(container, buttons[i].first, &m_buttons[i].handle);
        }

        input->CreateScalarComponent(container, "/input/trigger/value", &m_triggerValue, vr::VRScalarType_Absolute, vr::VRScalarUnits_NormalizedOneSided);
        input->CreateScalarComponent(container, "/input/grip/value", &m_gripValue, vr::VRScalarType_Absolute, vr::VRScalarUnits_NormalizedOneSided);
        input->CreateScalarComponent(container, "/input/joystick/x", &m_stickX, vr::VRScalarType_Absolute, vr::VRScalarUnits_NormalizedTwoSided);
        input->CreateScalarComponent(container, "/input/joystick/y", &m_stickY, vr::VRScalarType_Absolute, vr::VRScalarUnits_NormalizedTwoSided);
        m_lastFlags = 0;
        m_lastSampleTime = 0;
        m_lastRenderTime = 0;
        m_connected = false;
        {
            std::lock_guard<std::mutex> lock(m_poseMutex);
            m_pose = {};
        }
        m_id = id;
        return vr::VRInitError_None;
    }

    void Deactivate() override { m_id = vr::k_unTrackedDeviceIndexInvalid; }
    void EnterStandby() override {}
    void* GetComponent(const char*) override { return nullptr; }
    void DebugRequest(const char*, char* response, uint32_t size) override {
        if (size) response[0] = '\0';
    }

    vr::DriverPose_t GetPose() override { return CurrentPose(); }

    void Publish(const AuraVRHandState& hand, bool connected, bool fresh, double age, double silence,
                 double sampleTime, bool fromPhone, const double* headPosition) {
        if (m_id == vr::k_unTrackedDeviceIndexInvalid) return;
        const bool valid = connected && fresh && (hand.flags & AURAVR_HAND_TRACKED);
        if (!valid && m_lastSampleTime == 0 && m_lastFlags == 0 && m_connected == connected) return;
        m_connected = connected;
        // A camera change is not hand motion. Never predict from the other
        // camera's depth, orientation or clock, even for the first frame.
        if (valid && (fromPhone != m_fromPhone || m_relative != (headPosition != nullptr))) {
            m_lastSampleTime = 0;
            m_lastRenderTime = 0;
            m_fromPhone = fromPhone;
            m_relative = headPosition != nullptr;
        }
        // Keep the last pose longer than the last controls if packets stop.
        const uint32_t flags = valid && silence < 0.255 ? hand.flags & ~AURAVR_HAND_HEAD_RELATIVE : 0;
        const bool newSample = valid && m_lastSampleTime != sampleTime;
        const double frameTime = sampleTime + age;
        const double frameDelta = frameTime - m_lastRenderTime;
        // New samples and button transitions go out immediately. Limit redundant
        // predictions when SteamVR calls RunFrame faster than its display rate.
        if (valid && !newSample && flags == m_lastFlags && frameDelta >= 0 && frameDelta < 1.0 / 160)
            return;
        if (newSample) UpdateMotion(hand, sampleTime);
        if (!valid) {
            m_lastSampleTime = 0;
            m_lastRenderTime = 0;
        }
        vr::DriverPose_t pose{};
        pose.qWorldFromDriverRotation.w = 1;
        pose.qDriverFromHeadRotation.w = 1;
        pose.qRotation.w = 1;
        pose.deviceIsConnected = connected;
        pose.poseIsValid = valid;
        pose.result = valid ? vr::TrackingResult_Running_OK : vr::TrackingResult_Running_OutOfRange;
        if (valid) {
            // Continue at full speed after receipt, then ease to a stop if the
            // next camera sample is late. Reserve a little lead for inference.
            const double elapsed = std::max(0.0, silence) + std::clamp(age - silence, 0.0, 0.012);
            const double horizon = std::clamp(0.85 * m_sampleInterval, 0.032, 0.090);
            const double linearLead = PredictionLead(elapsed, std::min(horizon, 0.085 / std::max(1.0, Length(m_velocity))));
            const double angularLead = PredictionLead(elapsed, std::min(horizon, 0.20 / std::max(2.0, m_angularSpeed)));
            const double response = std::clamp(0.24 * m_sampleInterval, 0.010, 0.018);
            const double blend = m_lastRenderTime > 0 && frameDelta > 0 && frameDelta < 0.12
                ? -std::expm1(-frameDelta / response) : 1;
            const auto target = BlendRotation(m_previousRotation, m_rotation, 1 + angularLead * m_angularLeadRate);
            m_renderRotation = BlendRotation(m_renderRotation, target, blend);
            pose.qRotation = m_renderRotation;
            for (size_t i = 0; i < m_position.size(); ++i) {
                const double predicted = m_position[i] + m_velocity[i] * linearLead;
                m_renderPosition[i] += blend * (predicted - m_renderPosition[i]);
                // The same HMD translation applies to both hands, even between
                // phone frames. It never enters the palm velocity or depth filter.
                pose.vecPosition[i] = m_renderPosition[i] + (headPosition ? headPosition[i] : 0.0);
            }
            m_lastRenderTime = frameTime;
        }
        {
            std::lock_guard<std::mutex> lock(m_poseMutex);
            m_pose = pose;
        }
        vr::VRServerDriverHost()->TrackedDevicePoseUpdated(m_id, pose, sizeof(pose));

        const uint32_t changed = flags ^ m_lastFlags;
        m_lastFlags = flags;
        auto* input = vr::VRDriverInput();
        for (const auto& button : m_buttons) {
            if (button.handle && (changed & button.flag))
                input->UpdateBooleanComponent(button.handle, (flags & button.flag) != 0, 0);
        }
        if (m_triggerValue && (changed & AURAVR_HAND_TRIGGER))
            input->UpdateScalarComponent(m_triggerValue, (flags & AURAVR_HAND_TRIGGER) ? 1.f : 0.f, 0);
        if (m_gripValue && (changed & AURAVR_HAND_GRIP))
            input->UpdateScalarComponent(m_gripValue, (flags & AURAVR_HAND_GRIP) ? 1.f : 0.f, 0);
        if ((changed & AURAVR_HAND_STICK) || (newSample && (flags & AURAVR_HAND_STICK))) {
            if (m_stickX) input->UpdateScalarComponent(m_stickX, (flags & AURAVR_HAND_STICK) ? hand.stickX : 0.f, 0);
            if (m_stickY) input->UpdateScalarComponent(m_stickY, (flags & AURAVR_HAND_STICK) ? hand.stickY : 0.f, 0);
        }
    }

private:
    using MotionVector = std::array<double, 3>;

    static double Length(const MotionVector& v) {
        return std::sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]);
    }

    static double PredictionLead(double elapsed, double horizon) {
        return -horizon * std::expm1(-elapsed / horizon);
    }

    static double DirectionalGain(const MotionVector& before, const MotionVector& now) {
        const double norm = Length(before) * Length(now);
        if (norm < 1e-7) return 1;
        const double dot = before[0]*now[0] + before[1]*now[1] + before[2]*now[2];
        return std::clamp(dot / norm, 0.0, 1.0);
    }

    static double RotationDot(vr::HmdQuaternion_t a, vr::HmdQuaternion_t b) {
        return a.w*b.w + a.x*b.x + a.y*b.y + a.z*b.z;
    }

    static vr::HmdQuaternion_t BlendRotation(vr::HmdQuaternion_t a, vr::HmdQuaternion_t b, double amount) {
        const double weight = RotationDot(a, b) < 0 ? -amount : amount;
        const double keep = 1 - amount;
        vr::HmdQuaternion_t q{keep*a.w + weight*b.w, keep*a.x + weight*b.x,
                               keep*a.y + weight*b.y, keep*a.z + weight*b.z};
        const double length = std::sqrt(RotationDot(q, q));
        return {q.w / length, q.x / length, q.y / length, q.z / length};
    }

    void UpdateMotion(const AuraVRHandState& hand, double sampleTime) {
        const MotionVector position{hand.x, hand.y, hand.z};
        const double elapsed = sampleTime - m_lastSampleTime;
        m_previousRotation = m_rotation;
        m_rotation = {hand.qw, hand.qx, hand.qy, hand.qz};
        m_angularLeadRate = 0;
        m_angularSpeed = 0;
        if (m_lastSampleTime > 0 && elapsed >= 0.006 && elapsed <= 0.20) {
            m_sampleInterval += 0.36 * (elapsed - m_sampleInterval);
            const auto& a = m_previousRotation;
            const auto& b = m_rotation;
            const double dot = RotationDot(a, b);
            // Vector part of the world-space rotation between consecutive samples.
            const double sign = dot < 0 ? -1 : 1;
            const MotionVector turn{
                sign * (b.x*a.w - b.w*a.x - b.y*a.z + b.z*a.y),
                sign * (b.y*a.w - b.w*a.y - b.z*a.x + b.x*a.z),
                sign * (b.z*a.w - b.w*a.z - b.x*a.y + b.y*a.x)
            };
            const double angle = 2 * std::atan2(Length(turn), std::abs(dot));
            const bool coherentTurn = angle > 0.006 && angle < 0.75;
            if (coherentTurn) {
                m_angularLeadRate = DirectionalGain(m_lastTurn, turn) / elapsed;
                m_angularSpeed = angle * m_angularLeadRate;
            }
            m_lastTurn = coherentTurn ? turn : MotionVector{};
            MotionVector velocity{};
            for (size_t i = 0; i < velocity.size(); ++i)
                velocity[i] = (position[i] - m_position[i]) / elapsed;
            const double speed = Length(velocity);
            const double scale = std::clamp((speed - 0.045) / 0.10, 0.0, 1.0) *
                std::min(1.0, 2.3 / std::max(speed, 0.045)) * DirectionalGain(m_lastVelocity, velocity);
            for (size_t i = 0; i < velocity.size(); ++i)
                m_velocity[i] = velocity[i] * scale;
            m_lastVelocity = speed > 0.045 ? velocity : MotionVector{};
        } else {
            m_velocity = {};
            m_lastVelocity = {};
            m_lastTurn = {};
            m_sampleInterval = 0.05;
        }
        m_lastSampleTime = sampleTime;
        m_position = position;
    }

    static vr::DriverPose_t* GetPoseMsvc(void* object, vr::DriverPose_t* out) {
        *out = static_cast<AuraHandController*>(object)->CurrentPose();
        return out;
    }

    vr::DriverPose_t CurrentPose() {
        std::lock_guard<std::mutex> lock(m_poseMutex);
        return m_pose;
    }

    bool m_left;
    uint32_t m_id = vr::k_unTrackedDeviceIndexInvalid;
    struct Button { vr::VRInputComponentHandle_t handle; uint32_t flag; };
    std::array<Button, 12> m_buttons{};
    uint32_t m_lastFlags = 0;
    bool m_connected = false;
    bool m_fromPhone = false;
    bool m_relative = false;
    double m_lastSampleTime = 0;
    MotionVector m_position{}, m_velocity{}, m_lastVelocity{}, m_lastTurn{};
    MotionVector m_renderPosition{};
    vr::HmdQuaternion_t m_previousRotation{1, 0, 0, 0}, m_rotation{1, 0, 0, 0}, m_renderRotation{1, 0, 0, 0};
    double m_lastRenderTime = 0, m_angularLeadRate = 0, m_angularSpeed = 0;
    double m_sampleInterval = 0.05;
    vr::VRInputComponentHandle_t m_triggerValue{}, m_gripValue{}, m_stickX{}, m_stickY{};
    void* m_vtable[6]{};
    std::mutex m_poseMutex;
    vr::DriverPose_t m_pose{};
};
