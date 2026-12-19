//! A segment owns one explicit inference allowance. Resuming skips all prior dispatch.
use super::*;

pub(super) struct Segment {
    pub interactive: bool,
    pub after: i32,
    pub steps: i32,
    pub text: String,
    pub elapsed: u128,
}

impl Default for Segment {
    fn default() -> Self {
        Self {
            interactive: false,
            after: 0,
            steps: 10,
            text: String::new(),
            elapsed: 0,
        }
    }
}

impl Segment {
    pub fn read(
        spec: &Value,
        path: &Path,
        dir: &mut PathBuf,
        thread: &mut ThreadId,
    ) -> Result<Self> {
        let last = spec["segments"].as_array().and_then(|s| s.last());
        let steps = last.unwrap_or(spec)["steps"].as_i64().unwrap_or(10);
        if !(1..=10).contains(&steps) {
            return Err("invalid step budget");
        }
        let mut segment = Self {
            interactive: spec["interactive"] == true,
            steps: steps as i32,
            ..Self::default()
        };
        let Some(prev) = last else { return Ok(segment) };
        let n = prev["after"].as_i64().ok_or("missing checkpoint")?;
        if n < 1 || n + steps > i32::MAX as i64 {
            return Err("invalid checkpoint");
        }
        let read = |name: &str| -> Result<Value> {
            serde_json::from_slice(
                &fs::read(path.join(format!("{name}-{n:02}.json")))
                    .map_err(|_| "missing checkpoint evidence")?,
            )
            .map_err(|_| "invalid checkpoint evidence")
        };
        let prior = read("请求")?;
        let receipt = read("回执")?;
        let thought = prev["thought"].as_str().ok_or("missing thought")?;
        if !matches!(thought, "启蒙" | "梳理印象") && ThreadId::from_string(thought).is_err() {
            return Err("invalid thought");
        }
        *dir = dir.with_file_name(thought);
        *thread = ThreadId::from_string(prior["thread_id"].as_str().ok_or("missing thread")?)
            .map_err(|_| "invalid thread")?;
        let heart: Value = serde_json::from_slice(
            &fs::read(dir.join("脑海.json")).map_err(|_| "missing continuation input")?,
        )
        .map_err(|_| "invalid continuation input")?;
        if ["model", "effort", "base"]
            .iter()
            .any(|k| prior[*k] != heart[*k])
            || prior["base"]
                != fs::read_to_string(path.join("系统提示词.txt")).map_err(|_| "missing system")?
            || spec["model"] != prior["model"]
            || spec["effort"] != prior["effort"]
        {
            return Err("continuation mismatch");
        }
        segment.after = n as i32;
        segment.elapsed = receipt["elapsed_ms"].as_u64().unwrap_or(0) as u128;
        segment.text = prev["text"].as_str().unwrap_or_default().to_owned();
        Ok(segment)
    }

    pub fn pause(&self, path: &Path, n: i32) -> Option<&'static str> {
        if path.join(format!("暂停-{}.json", self.after)).exists() {
            Some("manual")
        } else if n == self.after + self.steps {
            Some("budget")
        } else {
            None
        }
    }
}
