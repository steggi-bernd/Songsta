// Machine-specific values of the QA scripts that drive a real Android phone: the Android SDK folder and the
// phone's adb address. They come from the environment (ANDROID_HOME, ANDROID_SERIAL) or from
// .test-build/qa-local.json, which git ignores, so no home address or user folder lands in the repository.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const saved = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(".test-build/qa-local.json"), "utf8"));
  } catch {
    return {};
  }
})();

/** The Android SDK: ANDROID_HOME, ANDROID_SDK_ROOT, qa-local.json's "androidSdk", or Android Studio's default folder. */
export const androidSdk =
  process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || saved.androidSdk || path.join(os.homedir(), "AppData", "Local", "Android", "Sdk");
export const adbPath = path.join(androidSdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");

/** The phone's adb address as `adb devices` lists it: ANDROID_SERIAL, or qa-local.json's "device". */
export function androidDevice() {
  const device = process.env.ANDROID_SERIAL || saved.device;
  if (!device) throw new Error('Set ANDROID_SERIAL to the phone\'s adb address, or "device" in .test-build/qa-local.json.');
  return device;
}
