//! Standalone subscription search. No model prompt, session history or credentials on stdout.
use codex_api::{
    ApiError, ExternalWebAccess, ReqwestTransport, SearchClient, SearchCommands, SearchInput,
    SearchRequest, SearchSettings, TransportError,
};
use codex_core::config::Config;
use codex_http_client::ClientRouteClass;
use codex_login::default_client::{ClientRedirectPolicy, create_client_for_route_async};
use codex_model_provider::SharedModelProvider;
use codex_model_provider_info::CHATGPT_CODEX_BASE_URL;
use serde_json::{Value, json};

fn request(mut input: Value) -> Result<SearchRequest, String> {
    let id = input["id"]
        .as_str()
        .ok_or("missing search session")?
        .to_owned();
    let model = input["model"]
        .as_str()
        .ok_or("missing search model")?
        .to_owned();
    let raw = input["args"]
        .as_object_mut()
        .ok_or("missing search arguments")?;
    let context = raw
        .remove("context")
        .map(|v| {
            v.as_str()
                .filter(|s| !s.trim().is_empty())
                .map(|s| SearchInput::Text(s.into()))
                .ok_or("context 应为非空文本")
        })
        .transpose()?;
    let max = raw
        .remove("max_output_tokens")
        .map(|v| {
            v.as_u64()
                .filter(|n| *n > 0)
                .ok_or("max_output_tokens 应为正整数")
        })
        .transpose()?;
    let commands: SearchCommands =
        serde_json::from_value(input["args"].clone()).map_err(|e| format!("搜索参数错误 · {e}"))?;
    if serde_json::to_value(&commands).unwrap() != input["args"] {
        return Err("搜索包含未知字段或空值".into());
    }
    Ok(SearchRequest {
        id,
        model,
        reasoning: None,
        input: context,
        commands: Some(commands),
        settings: Some(SearchSettings {
            external_web_access: Some(ExternalWebAccess::Boolean(true)),
            ..Default::default()
        }),
        max_output_tokens: Some(max.unwrap_or(4000)),
    })
}

async fn search(cfg: &Config, provider: &SharedModelProvider) -> Result<Value, String> {
    let request =
        request(serde_json::from_reader(std::io::stdin()).map_err(|_| "invalid search request")?)?;
    let routing = cfg.workspace_routing_context();
    let s = codex_model_provider::resolve_request(
        provider.as_ref(),
        None,
        Some(&routing),
        cfg.http_client_factory(),
    )
    .await
    .map_err(|_| "搜索鉴权或路由失败")?;
    if s.api_provider.base_url != CHATGPT_CODEX_BASE_URL {
        return Err("unexpected search endpoint".into());
    }
    let transport = ReqwestTransport::from_http_client(
        create_client_for_route_async(
            s.http_client_factory,
            s.api_provider.url_for_path("alpha/search"),
            ClientRouteClass::Api,
            ClientRedirectPolicy::Reject,
        )
        .await
        .map_err(|_| "搜索连接初始化失败")?,
    );
    let client = SearchClient::new(transport, s.api_provider, s.api_auth);
    println!("{}", json!({"request":request}));
    let answer = client
        .search(&request, Default::default())
        .await
        .map_err(|err| match err {
            ApiError::Transport(TransportError::Http { status, .. })
            | ApiError::Api { status, .. } => format!("搜索服务 HTTP {status}"),
            ApiError::Transport(TransportError::Timeout) => "搜索连接超时".to_owned(),
            ApiError::Transport(_) => "搜索服务连接失败".to_owned(),
            _ => format!(
                "搜索失败 · {}",
                err.to_string().chars().take(300).collect::<String>()
            ),
        })?;
    Ok(json!({"output":answer.output,"results":answer.results}))
}

pub async fn run(cfg: &Config, provider: &SharedModelProvider) {
    let value = search(cfg, provider)
        .await
        .unwrap_or_else(|error| json!({"error":error}));
    println!("{}", value);
}
