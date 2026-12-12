//! Runs Kanaria as Parakeet's Parapper transcribes a file: parapper-stt-engine's OfflineTranscriptionService, which
//! adds Parapper's 320 ms of silence and 10 ms fades around the audio, over the engine parapper-models builds for
//! Kanaria, as the app's model_factory.rs builds it: the INT8 encoder and the FP32 decoder and joiner in ONNX Runtime
//! on the CPU, the encoder on `threads` threads and the decoder and joiner on one, and greedy decoding (the app's Fast
//! mode) or the modified beam search of Kanaria's beam size (its Accurate mode).
//!
//! usage: kanaria-parapper <libonnxruntime> <model folder> <threads> greedy|beam
//!
//! The model folder is laid out as Parapper downloads Kanaria: onnx/encoder.q8.onnx, onnx/decoder.onnx,
//! onnx/joiner.onnx and tokens.txt. Each request on stdin is a little-endian u32 count of samples and that many
//! little-endian float32 samples of mono audio at 16 kHz; each answer on stdout is one JSON line, {"text": ...} or
//! {"error": ...}. The first line, once the sessions are made, is {"ready": true}.

use std::io::{self, BufWriter, Read, Write};
use std::path::Path;

use anyhow::{Context, Result, bail};
use parapper_models::asr::backend::{AsrDecodingStrategy, build_engine_with_decoding};
use parapper_models::asr::contracts::KANARIA;
use parapper_models::asr::{AsrModel, AsrModelConfig, AsrPrecision, SAMPLE_RATE_HZ};
use parapper_stt_engine::{AsrModelRegistry, OfflineTranscriptionRequest, OfflineTranscriptionService};

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 5 {
        bail!("usage: kanaria-parapper <libonnxruntime> <model folder> <threads> greedy|beam");
    }
    ort::init_from(&args[1])?.with_name("kanaria-parapper").with_telemetry(false).commit();
    let threads: i32 = args[3].parse().context("threads is not a number")?;
    let decoding = match args[4].as_str() {
        "greedy" => AsrDecodingStrategy::Greedy,
        "beam" => AsrDecodingStrategy::ReazonModifiedBeam { beam_size: KANARIA.beam_size },
        other => bail!("the decoding is greedy or beam, not {other}"),
    };
    let model = AsrModel::KanariaJaLocal;
    let config = AsrModelConfig::with_default_params(model);
    let engine = build_engine_with_decoding(Path::new(&args[2]), config, AsrPrecision::Int8Float32, threads, decoding)?;
    let mut registry = AsrModelRegistry::default();
    registry.insert(config, engine)?;
    let mut service = OfflineTranscriptionService::new(registry);

    let mut input = io::stdin().lock();
    let mut output = BufWriter::new(io::stdout().lock());
    writeln!(output, "{}", serde_json::json!({ "ready": true }))?;
    output.flush()?;
    let mut count = [0u8; 4];
    let mut job = 0u64;
    loop {
        match input.read_exact(&mut count) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(error) => return Err(error.into()),
        }
        let mut bytes = vec![0u8; u32::from_le_bytes(count) as usize * 4];
        input.read_exact(&mut bytes)?;
        let samples = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
        job += 1;
        let request = OfflineTranscriptionRequest { job_id: job.to_string(), model, sample_rate_hz: SAMPLE_RATE_HZ, samples };
        let answer = match service.transcribe(request) {
            Ok(result) => serde_json::json!({ "text": result.transcript.text }),
            Err(error) => serde_json::json!({ "error": error.to_string() }),
        };
        writeln!(output, "{answer}")?;
        output.flush()?;
    }
}
