//! Offline adapter. The workbench owns path resolution and passes bytes only.
use codex_utils_image::{PromptImageDecoder, PromptImageMode, load_data_url_for_prompt_uncached};
use serde_json::{Value, json};

fn encode() -> Result<Value, String> {
    let input: Value = serde_json::from_reader(std::io::stdin()).map_err(|e| e.to_string())?;
    let mode = match input["detail"].as_str() {
        Some("high") => PromptImageMode::HIGH_DETAIL,
        Some("original") => PromptImageMode::ORIGINAL_DETAIL,
        _ => return Err("invalid image detail".into()),
    };
    let img = load_data_url_for_prompt_uncached(
        input["url"].as_str().ok_or("missing image")?,
        mode,
        PromptImageDecoder::Sanitizer,
    )
    .map_err(|e| e.to_string())?;
    Ok(
        json!({"detail":input["detail"],"sourceWidth":img.source_width,"sourceHeight":img.source_height,
       "width":img.width,"height":img.height,"bytes":img.bytes.len(),"mime":img.mime,"url":img.into_data_url()}),
    )
}
pub async fn run() {
    let result = tokio::task::spawn_blocking(encode)
        .await
        .unwrap_or_else(|_| Err("image worker failed".into()));
    println!("{}", result.unwrap_or_else(|error| json!({"error":error})));
}
