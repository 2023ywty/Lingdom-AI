//! A frozen Core prefix with independent child threads. No scheduling or implicit sampling.
use crate::context::{Part, Snapshot};
use codex_core::test_support::{TestCodexResponsesRequestKind, responses_metadata};
use codex_core::{CodexResponsesMetadata, ModelClient, ModelClientSession};
use codex_protocol::{ThreadId, protocol::SessionSource};

pub struct Fork {
    session: ThreadId,
    thread: ThreadId,
    parent: Option<ThreadId>,
    input: Snapshot,
}

impl Fork {
    pub fn root(thread: ThreadId, input: Snapshot) -> Self {
        Self {
            session: thread,
            thread,
            parent: None,
            input,
        }
    }

    // Append only. Never replace existing items or let one sibling mutate another.
    pub fn child(
        &self,
        tail: impl IntoIterator<Item = (String, Part)>,
    ) -> Result<Self, &'static str> {
        let mut ctx = self.input.context().clone();
        for (key, part) in tail {
            if ctx.parts.insert(key, part).is_some() {
                return Err("duplicate branch key");
            }
        }
        Ok(Self {
            session: self.session,
            thread: ThreadId::new(),
            parent: Some(self.thread),
            input: ctx.snapshot(),
        })
    }

    pub fn thread(&self) -> ThreadId {
        self.thread
    }

    pub fn input(&self) -> &Snapshot {
        &self.input
    }

    // Each request gets its own turn and stream.
    // Only the session identity is shared for cache affinity, never a response stream.
    pub fn open(
        &self,
        client: &ModelClient,
        install: &str,
        source: &SessionSource,
    ) -> (ModelClientSession, CodexResponsesMetadata, ThreadId) {
        let turn = ThreadId::new();
        let metadata = responses_metadata(
            install,
            &self.session.to_string(),
            &self.thread.to_string(),
            Some(&turn.to_string()),
            format!("{}:0", self.thread),
            source,
            self.parent,
            TestCodexResponsesRequestKind::Turn,
        );
        (client.new_session(), metadata, turn)
    }
}
