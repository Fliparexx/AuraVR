#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define AURAVR_IPC_MAGIC 0x41555241u /* 'AURA' */
#define AURAVR_IPC_VERSION 2u

#define AURAVR_SHM_CONTROL L"Local\\AuraVR_Control_v2"
#define AURAVR_SHM_FRAME   L"Local\\AuraVR_Frame_v2"
#define AURAVR_EVT_FRAME   L"Local\\AuraVR_FrameReady_v2"
#define AURAVR_SHM_POSE_KINEMATICS L"Local\\AuraVR_PoseKinematics_v1"

#define AURAVR_MAX_FRAME_WIDTH  3840u
#define AURAVR_MAX_FRAME_HEIGHT 2160u
#define AURAVR_MAX_FPS 165
#define AURAVR_MAX_FRAME_BYTES  (AURAVR_MAX_FRAME_WIDTH * AURAVR_MAX_FRAME_HEIGHT * 4u)

#pragma pack(push, 1)
typedef struct AuraVRControlShm {
    uint32_t magic;
    uint32_t version;

    /* Desired HMD configuration (written by AuraVR.Server before/during SteamVR) */
    uint32_t targetWidth;
    uint32_t targetHeight;
    float targetFps;
    float ipdMeters;
    float fovDegrees;
    float renderScale;

    /* Pose state (written by AuraVR.Server at ~100Hz, read by SteamVR driver) */
    volatile uint64_t poseSeq;
    double qx;
    double qy;
    double qz;
    double qw;
    double px;
    double py;
    double pz;
    double avx;
    double avy;
    double avz;
    uint64_t poseTimestampQpc;
    uint8_t hmdConnected;
    uint8_t useCpuFrameCopy;
    uint8_t reserved[6];

    /* Driver status & GPU sharing (written by driver_auravr.dll) */
    volatile uint64_t driverFrameSeq;
    uint32_t driverActiveWidth;
    uint32_t driverActiveHeight;
    uint64_t sharedTextureHandle; /* DX11 HANDLE cast to uint64 */
    uint32_t adapterLuidLow;
    int32_t adapterLuidHigh;
    uint8_t driverActive;
    uint8_t reserved2[7];
} AuraVRControlShm;

/* Optional extension. AuraVRControlShm::poseSeq guards both maps. */
typedef struct AuraVRPoseKinematicsShm {
    uint64_t poseSeq;
    uint64_t poseTimestampQpc;
    double vx; /* meters/second in the same driver world space as position */
    double vy;
    double vz;
} AuraVRPoseKinematicsShm;

typedef struct AuraVRFrameShmHeader {
    volatile uint64_t frameSeq;
    uint32_t magic;
    uint32_t width;
    uint32_t height;
    uint32_t stride;
    uint32_t format; /* 87 = DXGI_FORMAT_B8G8R8A8_UNORM */
    uint32_t dataSize;
    uint32_t reserved;
} AuraVRFrameShmHeader;
#pragma pack(pop)

#ifdef __cplusplus
}
static_assert(sizeof(AuraVRControlShm) == 176, "The v2 IPC layout must remain compatible");
static_assert(sizeof(AuraVRPoseKinematicsShm) == 40, "Unexpected pose kinematics IPC layout");
#endif
