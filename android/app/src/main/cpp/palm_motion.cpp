// SPDX-License-Identifier: GPL-3.0-only
#include <jni.h>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/video/tracking.hpp>
#include <opencv2/imgproc.hpp>
#include <cmath>
#include <vector>

namespace {
cv::Mat gray(JNIEnv* env, jbyteArray jpeg) {
    std::vector<unsigned char> bytes(env->GetArrayLength(jpeg));
    env->GetByteArrayRegion(jpeg, 0, bytes.size(), reinterpret_cast<jbyte*>(bytes.data()));
    return cv::imdecode(bytes, cv::IMREAD_REDUCED_GRAYSCALE_2);
}
}

extern "C" JNIEXPORT jfloatArray JNICALL Java_com_auravr_vio_PalmMotion_estimate(
        JNIEnv* env, jclass, jbyteArray previous, jbyteArray current, jfloatArray coordinates) {
    try {
        if (env->GetArrayLength(coordinates) != 10) return nullptr;
        auto a = gray(env, previous), b = gray(env, current);
        if (a.empty() || a.size() != b.size()) return nullptr;
        float coords[10];
        env->GetFloatArrayRegion(coordinates, 0, 10, coords);
        std::vector<cv::Point2f> source, next, back, shifts;
        for (int i = 0; i < 10; i += 2) {
            if (!(coords[i] >= 0 && coords[i] < 1 && coords[i+1] >= 0 && coords[i+1] < 1)) return nullptr;
            source.emplace_back(coords[i]*a.cols, coords[i+1]*a.rows);
        }
        std::vector<uchar> ok, reverse;
        std::vector<float> error, backError;
        const cv::Rect bounds(0, 0, a.cols, a.rows);
        cv::Rect palm = cv::boundingRect(source) & bounds;
        if (palm.width < 4 || palm.height < 4) return nullptr;
        // Seed LK at the best coarse palm match, including abrupt reversals.
        const int radius = std::min(a.cols, a.rows) / 5;
        cv::Rect region = cv::Rect(palm.x-radius, palm.y-radius,
            palm.width+2*radius, palm.height+2*radius) & bounds;
        cv::Mat coarse, patch, scores;
        cv::resize(b(region), coarse, cv::Size(), .5, .5, cv::INTER_AREA);
        cv::resize(a(palm), patch, cv::Size(), .5, .5, cv::INTER_AREA);
        cv::matchTemplate(coarse, patch, scores, cv::TM_CCOEFF_NORMED);
        double score;
        cv::Point peak;
        cv::minMaxLoc(scores, nullptr, &score, nullptr, &peak);
        cv::Point2f seed;
        cv::Rect neighborhood(peak.x-3, peak.y-3, 7, 7);
        scores(neighborhood & cv::Rect(0,0,scores.cols,scores.rows)).setTo(-1);
        double runnerUp;
        cv::minMaxLoc(scores, nullptr, &runnerUp);
        if (score >= .75 && score-runnerUp >= .06)
            seed = cv::Point2f(region.x + 2*peak.x - palm.x, region.y + 2*peak.y - palm.y);
        for (const auto& p : source) next.push_back(p+seed);
        cv::TermCriteria criteria(cv::TermCriteria::COUNT | cv::TermCriteria::EPS, 20, .03);
        cv::calcOpticalFlowPyrLK(a,b,source,next,ok,error,cv::Size(21,21),3,criteria,cv::OPTFLOW_USE_INITIAL_FLOW);
        for (const auto& p : next) back.push_back(p-seed);
        cv::calcOpticalFlowPyrLK(b,a,next,back,reverse,backError,cv::Size(21,21),3,criteria,cv::OPTFLOW_USE_INITIAL_FLOW);
        for (size_t i=0; i<source.size(); ++i) {
            if (ok[i] && reverse[i] && error[i] < 24 && cv::norm(back[i]-source[i]) < 1.5 &&
                    cv::Rect(0,0,b.cols,b.rows).contains(cv::Point(next[i])))
                shifts.push_back(next[i]-source[i]);
        }
        int best = 0;
        cv::Point2f mean;
        for (auto seed : shifts) {
            int n = 0;
            cv::Point2f sum;
            for (auto delta : shifts) if (cv::norm(delta-seed) <= 3) { sum += delta; ++n; }
            if (n > best) { best = n; mean = sum*(1.f/n); }
        }
        if (best < 3) return nullptr;
        float out[] = {mean.x/a.cols, mean.y/a.rows};
        auto result = env->NewFloatArray(2);
        if (result) env->SetFloatArrayRegion(result,0,2,out);
        return result;
    } catch (const cv::Exception&) { return nullptr; }
}
