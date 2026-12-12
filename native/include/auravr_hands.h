#pragma once

#include <stdint.h>

#define AURAVR_SHM_HANDS L"Local\\AuraVR_CameraHands_v1"

enum AuraVRHandFlags : uint32_t {
    AURAVR_HAND_TRACKED = 1,
    AURAVR_HAND_TRIGGER = 2,
    AURAVR_HAND_GRIP = 4,
    AURAVR_HAND_PRIMARY = 8,
    AURAVR_HAND_SECONDARY = 16,
    AURAVR_HAND_STICK = 32,
    AURAVR_HAND_STICK_CLICK = 64,
    AURAVR_HAND_MENU = 128,
    AURAVR_HAND_SYSTEM = 256,
    AURAVR_HAND_THUMBREST = 512,
    // World axes with the HMD as origin, only for phone hands during webcam tracking.
    AURAVR_HAND_HEAD_RELATIVE = 0x1000
};

struct AuraVRHandState {
    uint32_t flags;
    float x, y, z;
    float qx, qy, qz, qw;
    float stickX, stickY;
};

struct AuraVRHandsShm {
    volatile uint64_t sequence;
    uint64_t timestampQpc;
    uint32_t enabled;
    AuraVRHandState hands[2];
};

static_assert(sizeof(AuraVRHandState) == 40, "Hand packet layout must match NativeHandState");
