use crate::tools::{Access, Effect, Tool};
use codex_protocol::{
    dynamic_tools::DynamicToolFunctionSpec,
    models::{FunctionCallOutputContentItem, FunctionCallOutputPayload},
};
use serde_json::{Value, json};

const NAME: &str = "web_search";
const LABEL: &str = "网络搜索、查阅网页、追查来源。可组合多条指令。context 为你主动附带的文字，默认不带对话。ref_id 可用搜索返回的引用，open 和 find 也接受 URL。";

fn schema() -> Value {
    let text = json!({"type":"string"});
    let int = json!({"type":"integer","minimum":0});
    let group = |props: Value, keys: &[&str]| {
        json!({"type":"array","minItems":1,"items":{
        "type":"object","properties":props,"required":keys,"additionalProperties":false}})
    };
    let query = group(
        json!({"q":text,"recency":int,"domains":{"type":"array","items":text}}),
        &["q"],
    );
    json!({"type":"object","additionalProperties":false,"properties":{
        "search_query":query,"literature_search_query":query,"image_query":query,
        "open":group(json!({"ref_id":text,"lineno":int}),&["ref_id"]),
        "click":group(json!({"ref_id":text,"id":int}),&["ref_id","id"]),
        "find":group(json!({"ref_id":text,"pattern":text}),&["ref_id","pattern"]),
        "screenshot":group(json!({"ref_id":text,"pageno":int}),&["ref_id","pageno"]),
        "weather":group(json!({"location":text,"start":text,"duration":int}),&["location"]),
        "finance":group(json!({"ticker":text,"market":text,"type":{"type":"string","enum":["equity","fund","crypto","index"]}}),&["ticker","type"]),
        "sports":group(json!({"tool":text,"fn":{"type":"string","enum":["schedule","standings"]},"league":{"type":"string","enum":["nba","wnba","nfl","nhl","mlb","epl","ncaamb","ncaawb","ipl"]},"team":text,"opponent":text,"date_from":text,"date_to":text,"num_games":int,"locale":text}),&["fn","league"]),
        "time":group(json!({"utc_offset":text}),&["utc_offset"]),
        "response_length":{"type":"string","enum":["short","medium","long"]},
        "context":text,"max_output_tokens":{"type":"integer","minimum":1}
    }})
}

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
        input_schema: schema(),
        output_schema: None,
        defer_loading: false,
    },
    run: |_, call| {
        let result = call.host.ok_or("workbench unavailable")?(NAME, call.id, call.args)?;
        if result.get("error").is_some() {
            return Ok(Effect::Failed(result));
        }
        let text = result["output"]
            .as_str()
            .ok_or("missing search output")?
            .to_owned();
        let payload = FunctionCallOutputPayload::from_content_items(vec![
            FunctionCallOutputContentItem::InputText { text },
        ]);
        Ok(Effect::Native(result, payload))
    },
};
