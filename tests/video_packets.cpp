// zig c++ -std=c++17 tests/video_packets.cpp -o build/video_packets.exe
#ifdef NDEBUG
#undef NDEBUG
#endif
#include "../native/encoder/video_packets.h"
#include <cassert>

int main() {
    using namespace auravr;
    VideoPackets packets;
    uint8_t output[160]{};
    bool key = false;

    // HEVC access unit with VPS, SPS, PPS and CRA. The next IDR has no headers.
    const uint8_t hevc[] = {0,0,1,64,1,9, 0,0,1,66,1,9, 0,0,1,68,1,9, 0,0,1,42,1,8};
    const uint8_t idr[] = {0,0,1,38,1,3};
    const uint8_t delta[] = {0,0,1,2,1,1};
    assert(packets.write(HEVC, delta, sizeof(delta), output, sizeof(output), key) == 0);
    assert(packets.write(HEVC, hevc, sizeof(hevc), output, sizeof(output), key) == sizeof(hevc) && key);
    assert(packets.write(HEVC, idr, sizeof(idr), output, sizeof(output), key) == sizeof(hevc) && key);
    assert(!memcmp(hevc, output, 18) && !memcmp(idr, output + 18, sizeof(idr)));
    assert(packets.write(HEVC, delta, sizeof(delta), output, sizeof(output), key) == sizeof(delta) && !key);
    assert(packets.write(HEVC, idr, sizeof(idr), output, 8, key) < 0);

    // Single-layer Intel IVF sample. Level 2.0 cannot describe 1280x720.
    packets = {};
    packets.setAv1Format(1280, 720, 60, 45000000);
    const uint8_t unit[] = {0x12,0, 0x0e,0,11,0,0,0,5,0x4c,0xff,0xb3,0xc0,0x2f,0xd0,4, 0x36,0,1,0x16};
    uint8_t ivf[44 + sizeof(unit)] = {'D','K','I','F',0,0,32,0,'A','V','0','1'};
    ivf[32] = sizeof(unit);
    memcpy(ivf + 44, unit, sizeof(unit));
    int size = packets.write(AV1, ivf, sizeof(ivf), output, sizeof(output), key);
    assert(size == sizeof(unit) - 2 && key);
    const uint8_t normalized[] = {0x12,0, 0x0a,11,0,0,0,0x4e,0xa6,0x7f,0xd9,0xe0,0x17,0xe8,2, 0x32,1,0x16};
    assert(!memcmp(output, normalized, sizeof(normalized)));
    const uint8_t repeat[] = {5,0,0,0,0,0,0,0,0,0,0,0, 0x12,0,0x32,1,0x16};
    assert(packets.write(AV1, repeat, sizeof(repeat), output, sizeof(output), key) == size && key);
    assert(!memcmp(output, normalized, sizeof(normalized)));
    assert(packets.write(AV1, repeat, sizeof(repeat) - 1, output, sizeof(output), key) < 0);
    packets = {};
    assert(packets.write(AV1, normalized, sizeof(normalized), output, sizeof(output), key) == size && key);
    assert(!memcmp(output, normalized, sizeof(normalized)));
    const uint8_t truncated[] = {0x0a,0x80,0x80};
    assert(packets.write(AV1, truncated, sizeof(truncated), output, sizeof(output), key) < 0);
}
