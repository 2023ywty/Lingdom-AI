//! One helper per terminal. Only stdio connects it to the local workbench.
use base64::{Engine, engine::general_purpose::STANDARD};
use codex_utils_pty::{ChildFds, spawn_pipe_process, spawn_pty_process};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Write},
    path::Path,
    time::Duration,
};
use tokio::{sync::mpsc, time::timeout};

// The official pipe backend can preserve descendants on normal shell exit.
// Enclose this helper BEFORE spawn, so even a forced helper exit closes the entire job.
fn contain() -> io::Result<()> {
    use winapi::um::{
        jobapi2::{AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject},
        processthreadsapi::GetCurrentProcess,
        winnt::{
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JobObjectExtendedLimitInformation,
        },
    };
    // SAFETY: unnamed, non-inheritable handle owned until process exit. Windows copies
    // the zero-initialized limit record synchronously. No other process is assigned.
    unsafe {
        let job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if job.is_null()
            || SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&mut limits as *mut JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32,
            ) == 0
            || AssignProcessToJobObject(job, GetCurrentProcess()) == 0
        {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}
fn emit(v: Value) {
    let mut out = io::stdout().lock();
    if writeln!(out, "{v}").and_then(|_| out.flush()).is_err() {
        std::process::exit(1)
    }
}
async fn pipe(mut rx: mpsc::Receiver<Vec<u8>>, name: &str) {
    while let Some(bytes) = rx.recv().await {
        emit(json!([name, STANDARD.encode(bytes)]))
    }
}
async fn serve() -> Result<(), Box<dyn std::error::Error>> {
    contain()?;
    let (tx, mut rx) = mpsc::channel(16);
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                break;
            };
            if tx.blocking_send(msg).is_err() {
                break;
            }
        }
        // The Node service closed the control pipe, including abnormal shutdown.
        std::process::exit(0)
    });
    let init = rx.recv().await.ok_or("no start")?;
    let cwd = Path::new(init["directory"].as_str().ok_or("no cwd")?);
    let command = init["command"].as_str().ok_or("no command")?;
    let shell = std::path::PathBuf::from(std::env::var("SystemRoot")?)
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let script = format!(
        "$OutputEncoding=[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);\n{command}"
    );
    let args = vec![
        "-NoLogo".into(),
        "-NoProfile".into(),
        "-Command".into(),
        script,
    ];
    let mut env = std::env::vars().collect::<std::collections::HashMap<_, _>>();
    if let Some(values) = init["variables"].as_object() {
        for (key, value) in values {
            env.retain(|k, _| k.to_uppercase() != key.to_uppercase());
            env.insert(key.clone(), value.as_str().ok_or("invalid environment value")?.into());
        }
    }
    let mut p = if init["tty"] == true {
        spawn_pty_process(
            shell,
            &args,
            cwd,
            &env,
            &None,
            Default::default(),
            ChildFds::Inherited(&[]),
        )
        .await
    } else {
        spawn_pipe_process(shell, &args, cwd, &env, &None, &[]).await
    }
    .map_err(|e| e.to_string())?;
    emit(json!(["ready"]));
    let out = tokio::spawn(pipe(p.stdout_rx, "stdout"));
    let err = tokio::spawn(pipe(p.stderr_rx, "stderr"));
    let code = loop {
        tokio::select! {
            result=&mut p.exit_rx=>break result?,
            Some(msg)=rx.recv()=>match msg["op"].as_str(){
                Some("write")=>{
                    let bytes=msg["text"].as_str().ok_or("no input")?.as_bytes().to_vec();
                    let ok=p.session.writer_sender().try_send(bytes).is_ok();
                    emit(json!(["ack",msg["seq"],ok]));
                }
                Some("close")=>{p.session.close_stdin();emit(json!(["ack",msg["seq"],true]));}
                Some("stop")=>p.session.request_terminate(),
                _=>return Err("unknown control".into()),
            }
        }
    };
    let drained = timeout(Duration::from_secs(1), async { tokio::join!(out, err) })
        .await
        .is_ok();
    emit(json!(["exit", code, drained]));
    Ok(())
}
pub async fn run() -> ! {
    if let Err(e) = serve().await {
        emit(json!(["error", e.to_string()]));
        std::process::exit(1)
    }
    std::process::exit(0)
}
