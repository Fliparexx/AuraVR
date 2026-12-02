#pragma once

#include <windows.h>
#include "auravr_ipc.h"

struct AuraVRPoseSnapshot {
    double qx = 0, qy = 0, qz = 0, qw = 1;
    double px = 0, py = 1.65, pz = 0;
    double avx = 0, avy = 0, avz = 0;
    uint64_t timestampQpc = 0;

    void ReadLatest(const AuraVRControlShm* shared) {
        if (!shared || shared->magic != AURAVR_IPC_MAGIC) return;
        const uint64_t sequence = shared->poseSeq;
        if (!sequence || (sequence & 1)) return;

        MemoryBarrier();
        const AuraVRPoseSnapshot sample{
            shared->qx, shared->qy, shared->qz, shared->qw,
            shared->px, shared->py, shared->pz,
            shared->avx, shared->avy, shared->avz,
            shared->poseTimestampQpc
        };
        MemoryBarrier();
        if (shared->poseSeq == sequence) *this = sample;
    }
};
