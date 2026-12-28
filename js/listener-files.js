// The second listener: Tilawa 3.0.0 with its models, and ONNX Runtime 1.30.0. Downloaded once, when it is turned on.
export const VERSION = '3.0.0';
export const FILES = {
  'tilawa.mjs': { bytes: 546517, sha256: 'b2410bf16e8cbd8a1b6ec0fade7aefd47e0e2ee6efe577bfffb624e046463e47' },
  'ort.wasm.min.mjs': { bytes: 50126, sha256: '219e6a1fc8a9938268d18efca3c91d310bd2f4a59bbd13744df5b2b7fc6cee3b' },
  'ort-wasm-simd-threaded.mjs': { bytes: 24381, sha256: 'e13f7f94fc51b4ca72b12faeb1ee95f4ace6dfbc8939bc718aabdc0a27c4299b' },
  'ort-wasm-simd-threaded.wasm': { bytes: 14239897, sha256: '3398c10d07d229bd91b364548e130e0e51a8e5704b88c7c083ebbeb78842dee2' },
  'stream.onnx': { bytes: 25730001, sha256: 'fa3afec750979740f4477cee9837f9fbe07290eea239e11743baddb06f19d8a0' },
  'verifier.onnx': { bytes: 13692713, sha256: '292b3eb01361e3d6c43b4ab07f68770026708e74abd0f9b0a91fc95057299a2a' },
  'reference.json': { bytes: 2274422, sha256: '09d628ac59dde4dd5f2c6cb159a3019f1ac95761c012d2eea347991aadc8ee08' },
};
export const BYTES = Object.values(FILES).reduce((n, f) => n + f.bytes, 0);
