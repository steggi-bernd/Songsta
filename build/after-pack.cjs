/**
 * What the Windows package doesn't need: the compiler for WebGPU's shaders, which nothing in Songsta uses. Without
 * it the app is 27 MB smaller on the disk, and the graphics process holds 54 MB less memory (measured 2026-12-25,
 * same graphics status either way; what draws the window compiles with d3dcompiler_47.dll, which stays).
 */
const fs = require("node:fs");
const path = require("node:path");

exports.default = async ({ electronPlatformName, appOutDir }) => {
  if (electronPlatformName !== "win32") return;
  for (const name of ["dxcompiler.dll", "dxil.dll"]) fs.rmSync(path.join(appOutDir, name), { force: true });
};
