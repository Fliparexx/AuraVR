#pragma once

#include <windows.h>

class FrameTimer {
public:
    void Open() {
        constexpr DWORD highResolution = 0x00000002; // CREATE_WAITABLE_TIMER_HIGH_RESOLUTION
        m_timer = CreateWaitableTimerExW(nullptr, nullptr, highResolution, TIMER_MODIFY_STATE | SYNCHRONIZE);
    }

    void Close() {
        if (m_timer) {
            CloseHandle(m_timer);
            m_timer = nullptr;
        }
    }

    void Wait(LONGLONG ticks) const {
        if (ticks <= 0) return;
        LARGE_INTEGER dueTime{};
        dueTime.QuadPart = -ticks;
        if (m_timer && SetWaitableTimer(m_timer, &dueTime, 0, nullptr, nullptr, FALSE)) {
            WaitForSingleObject(m_timer, INFINITE);
        } else {
            Sleep(static_cast<DWORD>((ticks + 9999) / 10000));
        }
    }

private:
    HANDLE m_timer = nullptr;
};
