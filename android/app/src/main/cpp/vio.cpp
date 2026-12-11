// SPDX-License-Identifier: GPL-3.0-only
#include <jni.h>

#include <algorithm>
#include <cmath>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <unordered_set>

#include <opencv2/calib3d.hpp>
#include <opencv2/core.hpp>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include "core/VioManager.h"
#include "state/State.h"
#include "utils/opencv_yaml_parse.h"
#include "utils/quat_ops.h"

namespace {
class AuraEstimator final : public ov_msckf::VioManager {
public:
    explicit AuraEstimator(ov_msckf::VioManagerOptions& options) : VioManager(options) {}

    size_t continuedTracks() {
        const auto ids = trackFEATS->get_last_ids();
        auto current = ids.find(0);
        size_t count = 0;
        std::unordered_set<size_t> next;
        if (current != ids.end()) {
            for (size_t id : current->second) {
                count += previous.count(id);
                next.insert(id);
            }
        }
        previous.swap(next);
        return count;
    }

private:
    std::unordered_set<size_t> previous;
};

struct Engine {
    int width = 0;
    int height = 0;
    int healthyFrames = 0;
    bool hadPose = false;
    cv::Mat image;
    cv::Mat bgr, rectified, map1, map2;
    std::unique_ptr<AuraEstimator> estimator;
};

Engine& instance(jlong handle) {
    return *reinterpret_cast<Engine*>(handle);
}

void fail(JNIEnv* env, const char* message) {
    const auto type = env->FindClass("java/lang/IllegalArgumentException");
    env->ThrowNew(type, message);
}

std::string readString(JNIEnv* env, jstring value) {
    const char* chars = env->GetStringUTFChars(value, nullptr);
    if (!chars) return {};
    std::string result(chars);
    env->ReleaseStringUTFChars(value, chars);
    return result;
}

double checkCalibration(const std::string& folder) {
    const cv::FileStorage chain(folder + "/kalibr_imucam_chain.yaml", cv::FileStorage::READ);
    const cv::FileStorage inertial(folder + "/kalibr_imu_chain.yaml", cv::FileStorage::READ);
    const auto camera = chain["cam0"];
    const auto imu = inertial["imu0"];
    if (camera.empty() || imu.empty()) throw std::runtime_error("Perfil Camera2/IMU incompleto.");
    const auto mount = camera["T_cam_imu"].empty() ? camera["T_imu_cam"] : camera["T_cam_imu"];
    const auto optical = camera["intrinsics"];
    const auto dims = camera["resolution"];
    const auto timeOffset = camera["timeshift_cam_imu"];
    const std::string model = camera["distortion_model"];
    if (mount.size() != 4 || optical.size() != 4 || dims.size() != 2 || camera["distortion_coeffs"].size() != 4 || timeOffset.empty() ||
        (model != "radtan" && model != "equidistant"))
        throw std::runtime_error("La calibración necesita intrínsecos, distorsión, desfase y T_cam_imu o T_imu_cam.");
    Eigen::Matrix4d transform;
    for (int row = 0; row < 4; ++row) {
        if (mount[row].size() != 4) throw std::runtime_error("La transformación cámara-IMU debe ser 4×4.");
        for (int col = 0; col < 4; ++col) transform(row, col) = static_cast<double>(mount[row][col]);
    }
    const Eigen::Matrix3d rotation = transform.block<3,3>(0,0);
    if (!transform.allFinite() || !(rotation.transpose() * rotation).isApprox(Eigen::Matrix3d::Identity(), 0.01) ||
        std::abs(rotation.determinant() - 1.0) > 0.01 || !transform.row(3).isApprox(Eigen::RowVector4d(0,0,0,1), 0.0001))
        throw std::runtime_error("La calibración cámara-IMU no contiene una transformación rígida válida.");
    for (const char* key : {"gyroscope_noise_density", "gyroscope_random_walk",
                            "accelerometer_noise_density", "accelerometer_random_walk"}) {
        if (imu[key].empty() || !(static_cast<double>(imu[key]) > 0.0))
            throw std::runtime_error("El perfil requiere las densidades de ruido y caminata aleatoria de la IMU.");
    }
    const auto focus = camera["auravr_focus_distance"];
    if (focus.empty()) return -1.0;
    const double distance = static_cast<double>(focus);
    if ((!focus.isInt() && !focus.isReal()) || !std::isfinite(distance) || distance < 0)
        throw std::runtime_error("El enfoque fijo del perfil de cámara no es válido.");
    return distance;
}
}

extern "C" JNIEXPORT jlong JNICALL Java_com_auravr_vio_OpenVins_create(
    JNIEnv* env, jclass, jstring directory, jdoubleArray metadata, jboolean shareHands) {
    try {
        const std::string folder = readString(env, directory);
        const double focus = checkCalibration(folder);
        auto parser = std::make_shared<ov_core::YamlParser>(folder + "/estimator_config.yaml", false);
        ov_msckf::VioManagerOptions options;
        options.print_and_load(parser);
        if (!parser->successful() || options.camera_intrinsics.count(0) != 1)
            throw std::runtime_error("OpenVINS no pudo leer la calibración.");
        const auto calibrated = options.camera_intrinsics.at(0);
        auto engine = std::make_unique<Engine>();
        engine->width = calibrated->w();
        engine->height = calibrated->h();
        const auto intrinsics = calibrated->get_value();
        const double outputFocal = intrinsics(0);
        const double focal = outputFocal / engine->width;
        if (!(focal > 0.1 && focal < 5) || engine->width < 320 || engine->width > 1920 ||
            engine->height < 240 || engine->height > 1080 || engine->width % 2 != 0 || engine->height % 2 != 0 ||
            !std::isfinite(options.calib_camimu_dt) || std::abs(options.calib_camimu_dt) > 0.15)
            throw std::runtime_error("Resolución, focal o desfase cámara-IMU fuera de rango.");
        options.num_opencv_threads = 1;
        options.use_aruco = false;
        options.init_options.init_dyn_use = false;
        engine->image.create(engine->height, engine->width, CV_8UC1);
        if (shareHands) {
            const cv::Size size(engine->width, engine->height);
            const cv::Matx33d raw(intrinsics(0), 0, intrinsics(2), 0, intrinsics(1), intrinsics(3), 0, 0, 1);
            const cv::Matx33d rectified(outputFocal, 0, size.width * .5, 0, outputFocal, size.height * .5, 0, 0, 1);
            const cv::Vec4d distortion(intrinsics(4), intrinsics(5), intrinsics(6), intrinsics(7));
            // Keep the same optical axes as the raw VIO image. The browser's
            // hand ray assumes a centered pinhole with square pixels.
            if (std::dynamic_pointer_cast<ov_core::CamEqui>(calibrated))
                cv::fisheye::initUndistortRectifyMap(raw, distortion, cv::Matx33d::eye(), rectified,
                    size, CV_16SC2, engine->map1, engine->map2);
            else
                cv::initUndistortRectifyMap(raw, distortion, cv::Matx33d::eye(), rectified,
                    size, CV_16SC2, engine->map1, engine->map2);
        }
        engine->estimator = std::make_unique<AuraEstimator>(options);
        const jdouble data[] = { static_cast<double>(engine->width), static_cast<double>(engine->height),
                                 focal, options.calib_camimu_dt, focus };
        env->SetDoubleArrayRegion(metadata, 0, 5, data);
        return reinterpret_cast<jlong>(engine.release());
    } catch (const std::exception& error) {
        fail(env, error.what());
        return 0;
    }
}

extern "C" JNIEXPORT void JNICALL Java_com_auravr_vio_OpenVins_imu(
    JNIEnv*, jclass, jlong handle, jdouble seconds, jfloat ax, jfloat ay, jfloat az, jfloat gx, jfloat gy, jfloat gz) {
    ov_core::ImuData sample;
    sample.timestamp = seconds;
    sample.am << ax, ay, az;
    sample.wm << gx, gy, gz;
    instance(handle).estimator->feed_measurement_imu(sample);
}

extern "C" JNIEXPORT jint JNICALL Java_com_auravr_vio_OpenVins_camera(
    JNIEnv* env, jclass, jlong handle, jdouble seconds, jbyteArray luma, jdoubleArray output) {
    try {
        auto& engine = instance(handle);
        const int length = engine.width * engine.height;
        // Optional fields [8..10] explain the existing gate without changing its result.
        const bool diagnostics = env->GetArrayLength(output) >= 11;
        double clockDelta = std::numeric_limits<double>::quiet_NaN();
        auto result = [&](jint status, int cause) -> jint {
            if (diagnostics) {
                const jdouble detail[] = {static_cast<double>(cause), clockDelta, static_cast<double>(engine.healthyFrames)};
                env->SetDoubleArrayRegion(output, 8, 3, detail);
            }
            return status;
        };
        if (env->GetArrayLength(luma) < length) return result(0, 6);
        env->GetByteArrayRegion(luma, 0, length, reinterpret_cast<jbyte*>(engine.image.data));
        ov_core::CameraData sample;
        sample.timestamp = seconds;
        sample.sensor_ids.push_back(0);
        sample.images.push_back(engine.image);
        sample.masks.push_back(cv::Mat::zeros(engine.height, engine.width, CV_8UC1));
        engine.estimator->feed_measurement_camera(sample);
        const auto tracks = engine.estimator->continuedTracks();
        const jdouble trackCount = static_cast<double>(tracks);
        env->SetDoubleArrayRegion(output, 7, 1, &trackCount);
        if (!engine.estimator->initialized()) return result(2, 1);
        const auto state = engine.estimator->get_state();
        clockDelta = state->_timestamp - seconds;
        const bool sameTime = std::abs(clockDelta) < 0.00001;
        const bool updated = sameTime && tracks >= 12;
        engine.healthyFrames = updated ? std::min(3, engine.healthyFrames + 1) : 0;
        if (engine.healthyFrames < 3) return result(engine.hadPose ? 0 : 2, !sameTime ? 2 : tracks < 12 ? 3 : 4);

        // OpenVINS poses use global Z-up and the JPL world-to-IMU convention.
        // Its calibrated extrinsic maps IMU into the camera's optical coordinates.
        auto extrinsic = state->_calib_IMUtoCAM.at(0);
        const Eigen::Matrix3d cameraFromWorld = ov_core::quat_2_Rot(extrinsic->quat()) *
                                                ov_core::quat_2_Rot(state->_imu->quat());
        const Eigen::Vector3d camera = state->_imu->pos() - cameraFromWorld.transpose() * extrinsic->pos();
        Eigen::Matrix3d worldBasis;
        worldBasis << 1,0,0, 0,0,1, 0,-1,0;
        const Eigen::Matrix3d opticalBasis = Eigen::Vector3d(1,-1,-1).asDiagonal();
        const Eigen::Vector3d position = worldBasis * camera;
        const Eigen::Quaterniond rotation(worldBasis * cameraFromWorld.transpose() * opticalBasis);
        if (!position.allFinite() || !rotation.coeffs().allFinite()) return result(0, 5);
        const jdouble values[] = {position.x(), position.y(), position.z(),
                                  rotation.x(), rotation.y(), rotation.z(), rotation.w()};
        env->SetDoubleArrayRegion(output, 0, 7, values);
        engine.hadPose = true;
        return result(1, 0);
    } catch (const std::exception& error) {
        fail(env, error.what());
        return 0;
    }
}

extern "C" JNIEXPORT jbyteArray JNICALL Java_com_auravr_vio_OpenVins_jpeg(
    JNIEnv* env, jclass, jlong handle, jbyteArray pixels) {
    auto& engine = instance(handle);
    const int luma = engine.width * engine.height;
    if (engine.map1.empty() || env->GetArrayLength(pixels) != luma * 3 / 2) return nullptr;
    jbyte* input = env->GetByteArrayElements(pixels, nullptr);
    if (!input) return nullptr;
    try {
        cv::Mat nv21(engine.height * 3 / 2, engine.width, CV_8UC1, input);
        cv::cvtColor(nv21, engine.bgr, cv::COLOR_YUV2BGR_NV21);
    } catch (const cv::Exception&) {
        env->ReleaseByteArrayElements(pixels, input, JNI_ABORT);
        return nullptr;
    }
    env->ReleaseByteArrayElements(pixels, input, JNI_ABORT);
    try {
        cv::remap(engine.bgr, engine.rectified, engine.map1, engine.map2, cv::INTER_LINEAR);
        std::vector<unsigned char> jpeg;
        if (!cv::imencode(".jpg", engine.rectified, jpeg, {cv::IMWRITE_JPEG_QUALITY, 74}) || jpeg.size() > 128000)
            return nullptr;
        const auto result = env->NewByteArray(static_cast<jsize>(jpeg.size()));
        if (result) env->SetByteArrayRegion(result, 0, static_cast<jsize>(jpeg.size()), reinterpret_cast<const jbyte*>(jpeg.data()));
        return result;
    } catch (const cv::Exception&) {
        return nullptr;
    }
}

extern "C" JNIEXPORT void JNICALL Java_com_auravr_vio_OpenVins_destroy(JNIEnv*, jclass, jlong handle) {
    delete &instance(handle);
}
