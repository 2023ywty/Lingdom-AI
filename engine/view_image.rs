use crate::tools::{Access, Effect, Tool};
use codex_protocol::{
    dynamic_tools::DynamicToolFunctionSpec,
    models::{
        FunctionCallOutputContentItem, FunctionCallOutputPayload, ImageDetail, ImageReference,
    },
};
use serde_json::{Value, json};

const NAME: &str = "view_image";
const LABEL: &str = "查看工作目录内的图片，使用相对路径。默认 high，可选 original 保留更多细节。";
pub(crate) const TOOL: Tool = Tool {
    name: NAME,
    access: |_| Access::Ordered,
    label: LABEL,
    initial: false,
    batch: false,
    enabled: |menu| matches!(menu.access[NAME].as_str(), Some("initial" | "deferred")),
    declare: |_| DynamicToolFunctionSpec {
        name: NAME.into(),
        description: LABEL.into(),
        input_schema: json!({"type":"object","properties":{
           "path":{"type":"string"},"detail":{"type":"string","enum":["high","original"]}
        },"required":["path"],"additionalProperties":false}),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| {
        let mut result = call.host.ok_or("workbench unavailable")?(NAME, call.id, call.args)?;
        if result.get("error").is_some() {
            return Ok(Effect::Failed(result));
        }
        let (image, detail) = take_image(&mut result)?;
        let payload = FunctionCallOutputPayload::from_content_items(vec![
            FunctionCallOutputContentItem::InputImage {
                image,
                detail: Some(detail),
            },
        ]);
        Ok(Effect::Native(result, payload))
    },
};

pub(crate) fn take_image(value: &mut Value) -> Result<(ImageReference, ImageDetail), String> {
    let detail = serde_json::from_value(value["detail"].clone()).map_err(|e| e.to_string())?;
    let Value::String(image_url) = value["url"].take() else {
        return Err("missing image data".into());
    };
    value.as_object_mut().unwrap().remove("url");
    Ok((ImageReference::Inline { image_url }, detail))
}
