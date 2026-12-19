//! Retain outgoing JSON only. Never export the trace bundle or authentication headers.
use super::*;
use codex_rollout_trace::{
    PayloadReader, RawTraceEvent, RawTraceEventPayload as Event, TraceWriter,
};
use std::sync::Arc;

// Local alignment, outside the captured body. Only compare full HTTP input arrays.
pub(crate) fn annotate(row: &mut Value, snapshot: &lingyu_step::context::Snapshot) {
    if row[0] != "wire" { return; }
    let Some(items) = row[3]["input"].as_array() else { return };
    let Ok(changes) = snapshot.compare_input(items) else { return };
    let ranges = changes.into_iter().map(|c| json!({
        "planned":[c.planned.start,c.planned.end],
        "encoded":[c.received.start,c.received.end]
    })).collect();
    if let Some(fields) = row.as_array_mut() {
        fields.push(Value::Array(ranges));
    }
}

pub(crate) struct Capture {
    writer: Arc<TraceWriter>,
    dir: tempfile::TempDir,
    id: String,
    model: String,
}
impl Capture {
    pub(crate) fn new(path: &Path, n: i32, model: &str) -> Result<Self> {
        let id = format!("{}-{n:02}", path.file_name().unwrap().to_string_lossy());
        let dir = tempfile::Builder::new()
            .prefix(".trace-")
            .tempdir_in(path)
            .map_err(|_| "trace directory")?;
        let writer = TraceWriter::create(dir.path(), id.clone(), id.clone(), id.clone())
            .map_err(|_| "trace writer")?;
        Ok(Self {
            writer: Arc::new(writer),
            dir,
            id,
            model: model.into(),
        })
    }
    pub(crate) fn context(&self) -> InferenceTraceContext {
        InferenceTraceContext::enabled(
            self.writer.clone(),
            self.id.clone(),
            self.id.clone(),
            self.model.clone(),
            "openai".into(),
        )
    }
    // Core records stream disposal on a separate task. Bound the wait even
    // when the HTTP handshake never produced a response stream.
    pub(crate) async fn read(&self, interrupted: bool) -> Result<Vec<Value>> {
        for _ in 0..if interrupted { 6 } else { 0 } {
            let rows = self.snapshot()?;
            if rows.iter().any(|row| matches!(row[0].as_str(),
                Some("wire_cancelled" | "wire_failed" | "wire_done"))) {
                return Ok(rows);
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        self.snapshot()
    }
    fn snapshot(&self) -> Result<Vec<Value>> {
        self.writer.flush().map_err(|_| "trace flush")?;
        let mut reader = PayloadReader::new(self.dir.path());
        let mut rows = Vec::new();
        let text =
            fs::read_to_string(self.dir.path().join("trace.jsonl")).map_err(|_| "trace missing")?;
        for line in text.lines() {
            let e: RawTraceEvent = serde_json::from_str(line).map_err(|_| "trace parse")?;
            let at = e.wall_time_unix_ms;
            rows.push(match e.payload {
                Event::InferenceStarted {
                    inference_call_id,
                    request_payload,
                    ..
                } => {
                    let body = reader
                        .read_json(&request_payload)
                        .map_err(|_| "request body unavailable")?;
                    json!(["wire", inference_call_id, at, body])
                }
                Event::InferenceCompleted {
                    inference_call_id,
                    response_id,
                    upstream_request_id,
                    ..
                } => json!([
                    "wire_done",
                    inference_call_id,
                    at,
                    response_id,
                    upstream_request_id
                ]),
                Event::InferenceFailed {
                    inference_call_id,
                    upstream_request_id,
                    ..
                } => json!(["wire_failed", inference_call_id, at, upstream_request_id]),
                Event::InferenceCancelled {
                    inference_call_id,
                    upstream_request_id,
                    ..
                } => json!(["wire_cancelled", inference_call_id, at, upstream_request_id]),
                _ => continue,
            });
        }
        Ok(rows)
    }
}
