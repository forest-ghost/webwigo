export async function createEngine() {
  const {dotnet} = await import("../_framework/dotnet.js");
  const runtime = await dotnet.withDiagnosticTracing(false).create();
  const entry = await runtime.getAssemblyExports("Foundation.Browser.dll");
  return async function run(action, bytes = new Uint8Array(), latitude = 48, longitude = 0, accuracy = 5, altitude = 0, text = "", promptId = "") {
    const result = JSON.parse(await entry.BrowserEngine.Run(action, bytes, latitude, longitude, accuracy, altitude, text, promptId));
    if (result.error) throw new Error(result.error);
    return result;
  };
}
