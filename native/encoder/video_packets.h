#pragma once
#include <cstdint>
#include <cstring>
#include <vector>

namespace auravr {
// Wire IDs are stable. 3 is PCM audio. The old Configure ABI uses 0 for JPEG.
constexpr int AVC = 1, JPEG = 2, HEVC = 4, AV1 = 5;

// WebCodecs consumes one Annex B access unit or one low-overhead AV1
// temporal unit. Keep parameter sets across samples, never across encoders.
class VideoPackets {
    std::vector<uint8_t> headers;
    bool ivf = false;
    bool started = false;

    static size_t startCode(const uint8_t* p, size_t n, size_t i) {
        for (; i + 3 <= n; ++i)
            if (!p[i] && !p[i + 1] && (p[i + 2] == 1 ||
                (p[i + 2] == 0 && i + 4 <= n && p[i + 3] == 1))) break;
        return i + 3 <= n ? i : n;
    }

    bool annexB(bool hevc, const uint8_t* p, size_t n, bool& key, bool& params) {
        unsigned sets = 0;
        std::vector<uint8_t> found;
        size_t i = startCode(p, n, 0);
        if (i == n) return false;
        while (i < n) {
            const size_t nal = i + (p[i + 2] ? 3 : 4);
            if (nal + (hevc ? 2 : 1) > n) return false;
            const int type = hevc ? (p[nal] >> 1) & 63 : p[nal] & 31;
            if (hevc ? type <= 31 : type >= 1 && type <= 5) {
                key = hevc ? type >= 16 && type <= 21 : type == 5;
                break; // no need to scan a multi-megabyte slice
            }
            const size_t end = startCode(p, n, nal + 1);
            const int index = type - (hevc ? 32 : 7);
            if (index >= 0 && index < (hevc ? 3 : 2)) {
                if (found.size() + end - i > 65536) return false;
                sets |= 1u << index;
                found.insert(found.end(), p + i, p + end);
            }
            i = end;
        }
        params = sets == (hevc ? 7u : 3u);
        if (params) headers.swap(found);
        return true;
    }

    uint8_t av1LevelTier = 0;
    bool singleLayer = false;

    // Intel can report level 2.0 for a frame larger than the level allows.
    // Chromium checks MaxPicSize before it will decode even the first frame.
    // Only repair Main, no timing info, one operating point, IDC=0, level=0.
    void cacheSequence(const uint8_t* p, size_t n, size_t payload) {
        headers.assign(p, p + n);
        const size_t size = n - payload;
        p += payload;
        singleLayer = size >= 5 && !p[0] && !p[1] && !p[2];
        if (!singleLayer || !av1LevelTier || p[3] >= 8 || size >= 127) return;

        // Levels >= 4.0 add a tier bit after the five level bits. Keep all
        // remaining fields including trailing_one_bit, growing by a byte if needed.
        const bool grow = (p[size - 1] & 1) != 0;
        headers.resize(2 + size + grow);
        headers[0] = 0x0a;
        headers[1] = static_cast<uint8_t>(size + grow);
        memcpy(headers.data() + 2, p, 3);
        headers[5] = av1LevelTier | (p[3] >> 1);
        for (size_t j = 4; j < size; ++j)
            headers[2 + j] = static_cast<uint8_t>((p[j - 1] << 7) | (p[j] >> 1));
        if (grow) headers.back() = 0x80;
    }

    int obus(const uint8_t* p, size_t n, uint8_t* dest, size_t capacity, bool& key) {
        size_t i = 0, used = 0;
        bool params = false, frame = false;
        auto append = [&](const uint8_t* data, size_t length) {
            if (length > capacity - used) return false;
            memcpy(dest + used, data, length);
            used += length;
            return true;
        };
        while (i < n) {
            const size_t start = i;
            const uint8_t h = p[i++];
            if ((h & 0x83) != 2) return -1;
            const int type = (h >> 3) & 15;
            const bool extension = (h & 4) != 0;
            if (extension) ++i;
            size_t size = 0;
            for (int shift = 0; ; shift += 7) {
                if (shift >= 56 || i >= n) return -1;
                const uint8_t b = p[i++];
                size |= size_t(b & 127) << shift;
                if (!(b & 128)) break;
            }
            if (size > n - i) return -1;
            const size_t end = i + size;
            if (type == 1) {
                if (!size || size > 65536 || (p[i] & 8)) return -1;
                cacheSequence(p + start, end - start, i - start);
                params = true;
                if (dest && !append(headers.data(), headers.size())) return -1;
            } else if (dest) {
                if (type == 3 || type == 6) {
                    if (!size || frame) return -1;
                    frame = true;
                    // show_existing_frame=0, frame_type=KEY_FRAME, show_frame=1
                    key = (p[i] & 0xf0) == 0x10;
                    if (key && !params && (headers.empty() || !append(headers.data(), headers.size()))) return -1;
                }
                // Empty layer extensions are invalid when operating_point_idc=0.
                if (singleLayer && extension && !p[start + 1]) {
                    const uint8_t base = h & ~4;
                    if (!append(&base, 1) || !append(p + start + 2, end - start - 2)) return -1;
                } else if (!append(p + start, end - start)) return -1;
            }
            i = end;
        }
        if (!frame || (!key && !started)) return 0;
        started = true;
        return static_cast<int>(used);
    }

public:
    // AV1 Annex A. Pick the first level/tier that can carry this NV12 stream
    // at its configured picture size, samples/second and target bitrate.
    void setAv1Format(int width, int height, int fps, int bitrate) {
        struct Level { int index, pixels, rate, mainMbps, highMbps; };
        static constexpr Level limits[] = {
            { 8, 2359296,   70778880,  12,  30},
            { 9, 2359296,  141557760,  20,  50},
            {12, 8912896,  267386880,  30, 100},
            {13, 8912896,  534773760,  40, 160},
            {14, 8912896, 1069547520,  60, 240},
            {17,35651584, 2139095040, 100, 480}
        };
        const int64_t pixels = int64_t(width) * height;
        for (const auto& l : limits) {
            if (pixels > l.pixels || pixels * fps > l.rate || bitrate > l.highMbps * 1000000) continue;
            av1LevelTier = static_cast<uint8_t>((l.index << 3) | (bitrate > l.mainMbps * 1000000 ? 4 : 0));
            break;
        }
    }

    void prime(int codec, const uint8_t* p, size_t n) {
        bool key = false, params = false;
        if (codec == AV1) obus(p, n, nullptr, 0, key);
        else annexB(codec == HEVC, p, n, key, params);
    }

    // Returns 0 while waiting for a random access point, -1 on invalid output.
    int write(int codec, const uint8_t* p, size_t n, uint8_t* dest, size_t capacity, bool& key) {
        bool params = false;
        key = false;
        if (codec == AV1) {
            // Intel's MFT wraps its first output in a DKIF file header and
            // every subsequent frame in a 12-byte little-endian IVF record.
            if (n >= 32 && !memcmp(p, "DKIF", 4)) {
                if (memcmp(p + 8, "AV01", 4) || p[6] != 32 || p[7]) return -1;
                ivf = true;
                p += 32;
                n -= 32;
            }
            if (ivf) {
                if (n < 12) return -1;
                uint32_t length;
                memcpy(&length, p, 4);
                p += 12;
                n -= 12;
                if (length != n) return -1;
            }
            return obus(p, n, dest, capacity, key);
        } else if (!annexB(codec == HEVC, p, n, key, params)) return -1;

        if (key && headers.empty()) return -1;
        if (!key && !started) return 0;
        const size_t prefix = key && !params ? headers.size() : 0;
        if (n > capacity || prefix > capacity - n) return -1;
        if (prefix) memcpy(dest, headers.data(), prefix);
        memcpy(dest + prefix, p, n);
        started = true;
        return static_cast<int>(n + prefix);
    }
};
} // namespace auravr
