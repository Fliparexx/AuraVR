#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Check a local AuraVR capture and optionally prepare it for kalibr_bagcreater."""

import argparse
from bisect import bisect_left
import csv
import io
import json
import math
from pathlib import Path
import shutil
from statistics import median
import tempfile
from zipfile import BadZipFile, ZipFile


FRAME_COLUMNS = (
    "frame_id", "timestamp_ns", "exposure_ns", "rolling_shutter_skew_ns",
    "focal_length_mm", "focus_distance_diopters", "crop_left", "crop_top",
    "crop_right", "crop_bottom", "ois_mode", "eis_mode", "af_state",
)
IMU_COLUMNS = ("sensor", "timestamp_ns", "x", "y", "z")
SOF_MARKERS = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
               0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


def read_rows(archive, name, required_columns):
    with archive.open(name) as stream, io.TextIOWrapper(stream, encoding="utf-8-sig") as text:
        rows = csv.DictReader(text, strict=True)
        fields = rows.fieldnames or []
        if len(set(fields)) != len(fields) or not set(required_columns).issubset(fields):
            raise ValueError(f"Faltan columnas o hay columnas duplicadas en {name}")
        for row in rows:
            if None in row or None in row.values():
                raise ValueError(f"Fila {rows.line_num} incompleta en {name}")
            yield row


def read_frames(archive):
    frames = []
    for row in read_rows(archive, "frames.csv", FRAME_COLUMNS):
        identifier, timestamp = int(row["frame_id"]), int(row["timestamp_ns"])
        if identifier < 0 or timestamp <= 0:
            raise ValueError("Identificador o tiempo inválido en frames.csv")
        if frames and (identifier <= frames[-1][0] or timestamp <= frames[-1][1]):
            raise ValueError("Los identificadores y tiempos de cámara deben aumentar")
        frames.append((identifier, timestamp, row))
    if len(frames) < 2:
        raise ValueError("Se necesitan al menos dos fotogramas")
    return frames


def read_imu(archive):
    sensors = {"accel": [], "gyro": []}
    for row in read_rows(archive, "imu.csv", IMU_COLUMNS):
        sensor = row["sensor"]
        timestamp = int(row["timestamp_ns"])
        vector = tuple(float(row[axis]) for axis in ("x", "y", "z"))
        if sensor not in sensors or timestamp <= 0 or not all(map(math.isfinite, vector)):
            raise ValueError("Sensor, tiempo o valores inválidos en imu.csv")
        stream = sensors[sensor]
        if stream and timestamp <= stream[-1][0]:
            raise ValueError(f"Los tiempos de {sensor} deben aumentar")
        stream.append((timestamp, vector))
    if min(map(len, sensors.values())) < 2:
        raise ValueError("Faltan muestras de acelerómetro o giroscopio")
    return sensors


def jpeg_size(data):
    # A Camera2 capture stores the luma as a JPEG. Read the SOF header without decoding it.
    if not (data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9")):
        return None
    offset = 2
    while offset + 4 < len(data) and data[offset] == 0xFF:
        marker = data[offset + 1]
        if marker == 0xFF:
            offset += 1
            continue
        if marker in (0xDA, 0xD9):
            break
        size = int.from_bytes(data[offset + 2:offset + 4], "big")
        if size < 2 or offset + size + 2 > len(data):
            break
        if marker in SOF_MARKERS and size >= 8:
            height = int.from_bytes(data[offset + 5:offset + 7], "big")
            width = int.from_bytes(data[offset + 7:offset + 9], "big")
            return width, height
        offset += size + 2
    return None


def frame_name(identifier):
    return f"frames/{identifier:06d}.jpg"


def get_timing(timestamps):
    gaps = [current - before for before, current in zip(timestamps, timestamps[1:])]
    return {
        "samples": len(timestamps),
        "first_ns": timestamps[0],
        "last_ns": timestamps[-1],
        "duration_s": (timestamps[-1] - timestamps[0]) / 1e9,
        "median_interval_ms": median(gaps) / 1e6,
        "maximum_gap_ms": max(gaps) / 1e6,
    }


def combined_imu(gyro, accelerometer, max_gap_ns):
    accel_times = [timestamp for timestamp, _ in accelerometer]
    for timestamp, angular in gyro:
        after = bisect_left(accel_times, timestamp)
        if after < len(accel_times) and accel_times[after] == timestamp:
            yield timestamp, *angular, *accelerometer[after][1]
        elif 0 < after < len(accel_times):
            prev_t, prev_a = accelerometer[after - 1]
            next_t, next_a = accelerometer[after]
            # Keep gyro timestamps and linearly interpolate only between nearby accel samples.
            if next_t - prev_t <= max_gap_ns:
                weight = (timestamp - prev_t) / (next_t - prev_t)
                acceleration = [a + weight * (b - a) for a, b in zip(prev_a, next_a)]
                yield timestamp, *angular, *acceleration


def inspect(archive):
    names = archive.namelist()
    if len(names) != len(set(names)):
        raise ValueError("El ZIP contiene nombres duplicados")
    required = {"session.json", "frames.csv", "imu.csv"}
    if missing := required.difference(names):
        raise ValueError("Faltan archivos en el ZIP: " + ", ".join(sorted(missing)))
    session = json.loads(archive.read("session.json"))
    if not isinstance(session, dict) or type(session.get("schemaVersion")) is not int or session["schemaVersion"] != 1:
        raise ValueError("Versión de captura AuraVR no compatible")
    timestamp_source = session.get("timestampSource")
    if timestamp_source != "REALTIME" and (type(timestamp_source) is not int or timestamp_source != 1):
        raise ValueError("La cámara debe usar el reloj REALTIME compartido con la IMU")
    dimensions = (session.get("width"), session.get("height"))
    if any(type(value) is not int or value <= 0 for value in dimensions):
        raise ValueError("Resolución inválida en session.json")
    if not isinstance(session.get("cameraId"), str) or not session["cameraId"]:
        raise ValueError("Falta el ID de la cámara en session.json")

    frames = read_frames(archive)
    if session.get("frameCount", len(frames)) != len(frames):
        raise ValueError("La cantidad de fotogramas difiere de session.json")
    frame_names = {frame_name(identifier) for identifier, _, _ in frames}
    if frame_names != {name for name in names if name.startswith("frames/") and name != "frames/"}:
        raise ValueError("Los JPEG del ZIP no coinciden con la lista de fotogramas")
    for name in sorted(frame_names):
        if jpeg_size(archive.read(name)) != dimensions:
            raise ValueError(f"Cabecera JPEG o resolución inválida en {name}")

    sensors = read_imu(archive)
    timing = {name: get_timing([timestamp for timestamp, _ in rows])
              for name, rows in sensors.items()}
    timing["camera"] = get_timing([timestamp for _, timestamp, _ in frames])
    max_accel_gap_ns = max(10, 2.5 * timing["accel"]["median_interval_ms"]) * 1e6
    imu = list(combined_imu(sensors["gyro"], sensors["accel"], max_accel_gap_ns))
    if len(imu) < 2:
        raise ValueError("Los flujos IMU no se solapan con una frecuencia suficiente")
    usable_frames = [entry for entry in frames if imu[0][0] <= entry[1] <= imu[-1][0]]
    if len(usable_frames) < 2:
        raise ValueError("Los tiempos de la cámara y de la IMU no se solapan")

    warnings = []
    dropped_frames = session.get("droppedFrames", 0)
    if type(dropped_frames) is not int or dropped_frames < 0:
        raise ValueError("Cantidad de fotogramas descartados inválida en session.json")
    if dropped_frames:
        warnings.append(f"La app descartó {dropped_frames} fotogramas durante la captura")
    if len(usable_frames) < len(frames):
        warnings.append(f"{len(frames) - len(usable_frames)} fotogramas fuera del intervalo IMU")
    if len(imu) < len(sensors["gyro"]):
        warnings.append(f"{len(sensors['gyro']) - len(imu)} muestras de giro sin aceleración cercana")
    for source, times in timing.items():
        if times["maximum_gap_ms"] > 5 * times["median_interval_ms"]:
            warnings.append(f"Intervalos irregulares en {source}; revisa las duraciones")

    camera_columns = ("crop_left", "crop_top", "crop_right", "crop_bottom",
                      "focal_length_mm", "focus_distance_diopters", "ois_mode", "eis_mode")
    camera_settings = {field: sorted({row[field] for _, _, row in frames})
                       for field in camera_columns}
    for field, values in camera_settings.items():
        if len(values) > 1:
            warnings.append(f"{field} cambió durante la captura")
    for field in ("ois_mode", "eis_mode"):
        if any(value not in ("", "0", "-1") for value in camera_settings[field]):
            warnings.append(f"La estabilización {field} aparece activa")
    report = {
        "camera_id": session["cameraId"],
        "resolution": dimensions,
        "timing": timing,
        "camera_settings": camera_settings,
        "reported_dropped_frames": dropped_frames,
        "frames_with_imu_coverage": len(usable_frames),
        "kalibr_imu_samples": len(imu),
        "warnings": warnings,
    }
    return report, usable_frames, imu


def export_kalibr(archive, destination, frames, imu, report):
    if destination.exists():
        raise ValueError("La carpeta de salida ya existe")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        output = Path(temporary) / "dataset"
        camera = output / "cam0"
        camera.mkdir(parents=True)
        for identifier, timestamp, _ in frames:
            # The Kalibr bag creator sorts image timestamps as strings and splits off 9 digits.
            (camera / f"{timestamp:020d}.jpg").write_bytes(archive.read(frame_name(identifier)))
        with (output / "imu0.csv").open("w", encoding="utf-8", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(("timestamp", "omega_x", "omega_y", "omega_z", "alpha_x", "alpha_y", "alpha_z"))
            writer.writerows((f"{row[0]:020d}", *row[1:]) for row in imu)
        # Kalibr recursively loads imu*.csv. Keep the original streams outside its naming convention.
        for original, name in (("imu.csv", "raw-sensors.csv"), ("frames.csv", "raw-frames.csv"),
                               ("session.json", "raw-session.json")):
            with archive.open(original) as source, (output / name).open("wb") as target:
                shutil.copyfileobj(source, target)
        (output / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n",
                                            encoding="utf-8")
        output.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("--kalibr", type=Path, metavar="OUTPUT_DIR",
                        help="write a new dataset folder for kalibr_bagcreater")
    args = parser.parse_args()
    try:
        with ZipFile(args.capture) as archive:
            report, frames, imu = inspect(archive)
            if args.kalibr:
                export_kalibr(archive, args.kalibr.resolve(), frames, imu, report)
    except (OSError, BadZipFile, RuntimeError, ValueError, csv.Error) as failure:
        parser.exit(1, f"Captura inválida o no disponible: {failure}\n")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
