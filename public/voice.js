let model;
self.onmessage = async ({ data }) => {
  try {
    const { pipeline, env } =
      await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js");
    env.allowLocalModels = false;
    model ??= await pipeline(
      "automatic-speech-recognition",
      "Xenova/whisper-tiny.en",
      { device: "wasm", dtype: "q8" },
    );
    const result = await model(data, {
      chunk_length_s: 20,
      stride_length_s: 3,
    });
    self.postMessage({ text: result.text });
  } catch {
    self.postMessage({
      error: "Transcription unavailable. You can still type your report.",
    });
  }
};
