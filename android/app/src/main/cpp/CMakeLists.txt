cmake_minimum_required(VERSION 3.18.1)
project(auravr_vio LANGUAGES CXX)

file(TO_CMAKE_PATH "${OPENVINS_MOBILE}" OPENVINS_MOBILE)
set(ov "${OPENVINS_MOBILE}/app/src/main/cpp/open_vins")
set(deps "${OPENVINS_MOBILE}/thirdparty")
set(opencv "${deps}/opencv/native")
set(boost "${deps}/boost")

set(core cpi/CpiV1.cpp cpi/CpiV2.cpp feat/Feature.cpp feat/FeatureDatabase.cpp feat/FeatureInitializer.cpp
    sim/BsplineSE3.cpp track/TrackBase.cpp track/TrackDescriptor.cpp track/TrackKLT.cpp track/TrackSIM.cpp
    track/TrackAruco.cpp types/Landmark.cpp utils/print.cpp)
set(init init/InertialInitializer.cpp static/StaticInitializer.cpp)
set(msckf core/VioManager.cpp core/VioManagerHelper.cpp state/Propagator.cpp state/State.cpp
    state/StateHelper.cpp update/UpdaterHelper.cpp update/UpdaterMSCKF.cpp update/UpdaterSLAM.cpp
    update/UpdaterZeroVelocity.cpp)
list(TRANSFORM core PREPEND "${ov}/ov_core/src/")
list(TRANSFORM init PREPEND "${ov}/ov_init/src/")
list(TRANSFORM msckf PREPEND "${ov}/ov_msckf/src/")
add_library(auravr_vio SHARED vio.cpp palm_motion.cpp ${core} ${init} ${msckf})
target_include_directories(auravr_vio SYSTEM PRIVATE "${ov}/ov_core/src" "${ov}/ov_init/src"
    "${ov}/ov_msckf/src" "${opencv}/jni/include" "${deps}/eigen3" "${boost}/include")
target_compile_features(auravr_vio PRIVATE cxx_std_17)
target_compile_definitions(auravr_vio PRIVATE ROS_AVAILABLE=0 ENABLE_ARUCO_TAGS=0 ANDRIOD=1)
# OpenVINS includes __FILE__ in diagnostics, so keep those paths relative in distributed APKs.
target_compile_options(auravr_vio PRIVATE -O2
    "-ffile-prefix-map=${OPENVINS_MOBILE}=open-vins-mobile"
    "-ffile-prefix-map=${CMAKE_CURRENT_SOURCE_DIR}=android/app/src/main/cpp")
add_library(opencv_java4 SHARED IMPORTED)
set_target_properties(opencv_java4 PROPERTIES IMPORTED_LOCATION "${opencv}/libs/${ANDROID_ABI}/libopencv_java4.so")
target_link_libraries(auravr_vio PRIVATE opencv_java4 log)
foreach(component chrono system filesystem thread date_time)
    add_library(boost_${component} SHARED IMPORTED)
    set_target_properties(boost_${component} PROPERTIES
        IMPORTED_LOCATION "${boost}/libs/${ANDROID_ABI}/libboost_${component}.so")
    target_link_libraries(auravr_vio PRIVATE boost_${component})
endforeach()
