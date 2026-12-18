//! Local provenance stays separate from the native items passed to Core.
use crate::Step;
use codex_protocol::models::{ContentItem, ResponseInputItem, ResponseItem, input_text};
use codex_protocol::openai_models::{ModelInfo, ReasoningEffort};
use indexmap::{IndexMap, IndexSet};
use serde_json::Value;
use similar::{Algorithm, DiffTag, capture_diff_slices};
use std::ops::Range;
use std::sync::Arc;

/// One selectable piece, from a single item to an entire exchange.
#[derive(Clone)]
pub struct Part {
    pub source: String,
    pub items: Arc<[ResponseItem]>,
}

impl Part {
    pub fn new(source: impl Into<String>, items: impl Into<Arc<[ResponseItem]>>) -> Self {
        Self {
            source: source.into(),
            items: items.into(),
        }
    }

    pub fn text(source: impl Into<String>, role: &str, text: impl Into<String>) -> Self {
        let content = if role == "assistant" {
            ContentItem::OutputText {
                text: text.into(),
                annotations: None,
                logprobs: None,
            }
        } else {
            input_text(text)
        };
        let item = ResponseInputItem::Message {
            role: role.into(),
            content: vec![content],
            phase: None,
        };
        Self::new(source, [ResponseItem::from(item)])
    }
}

/// Keys identify positions by name across edits. Separate keys may share the same Part.
#[derive(Clone, Default)]
pub struct Context {
    pub instructions: String,
    pub parts: IndexMap<String, Part>,
}

/// The preview, request, and later comparison share this immutable selection.
pub struct Snapshot(Context);

pub struct Entry<'a> {
    pub key: &'a str,
    pub source: &'a str,
    pub offset: usize,
    pub item: &'a ResponseItem,
}

#[derive(Debug)]
pub struct Change<'a> {
    pub key: &'a str,
    pub before: Option<usize>,
    pub after: Option<usize>,
    pub source_changed: bool,
    /// Native item positions that differ within a part present on both sides.
    pub changed_offsets: Vec<usize>,
}

#[derive(Debug)]
pub struct Difference<'a> {
    pub instructions_changed: bool,
    pub common_input_prefix: usize,
    pub parts: Vec<Change<'a>>,
}

/// Half-open item ranges. An empty side means insertion or deletion.
#[derive(Debug, PartialEq, Eq)]
pub struct InputChange {
    pub planned: Range<usize>,
    pub received: Range<usize>,
}

impl Context {
    /// Keep only the named parts in the requested order. Never silently drop an unknown key.
    pub fn select(&self, order: &[&str]) -> Result<Self, String> {
        let mut parts = IndexMap::with_capacity(order.len());
        for &key in order {
            let part = self
                .parts
                .get(key)
                .ok_or_else(|| format!("unknown part {key:?}"))?;
            if parts.insert(key.to_owned(), part.clone()).is_some() {
                return Err(format!(
                    "repeated part key {key:?}, use a distinct key for each copy"
                ));
            }
        }
        Ok(Self {
            instructions: self.instructions.clone(),
            parts,
        })
    }

    /// Preview and execution walk the same ordered native items, without a JSON round trip.
    pub fn entries(&self) -> impl Iterator<Item = Entry<'_>> {
        self.parts.iter().flat_map(|(key, part)| {
            part.items
                .iter()
                .enumerate()
                .map(move |(offset, item)| Entry {
                    key,
                    source: &part.source,
                    offset,
                    item,
                })
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot(self.clone())
    }

    /// Position changes include shifts caused by inserting or removing earlier parts.
    pub fn diff<'a>(&'a self, next: &'a Self) -> Difference<'a> {
        let mut parts = Vec::new();
        let added = next
            .parts
            .keys()
            .filter(|key| !self.parts.contains_key(*key));
        for key in self.parts.keys().chain(added) {
            let before = self.parts.get_index_of(key);
            let after = next.parts.get_index_of(key);
            let pair = self.parts.get(key).zip(next.parts.get(key));
            let source_changed = pair.is_some_and(|(a, b)| a.source != b.source);
            let mut changed_offsets = Vec::new();
            if let Some((a, b)) = pair
                && !Arc::ptr_eq(&a.items, &b.items)
            {
                changed_offsets.extend(
                    (0..a.items.len().max(b.items.len()))
                        .filter(|&i| a.items.get(i) != b.items.get(i)),
                );
            }
            if before != after || source_changed || !changed_offsets.is_empty() {
                parts.push(Change {
                    key,
                    before,
                    after,
                    source_changed,
                    changed_offsets,
                });
            }
        }
        Difference {
            instructions_changed: self.instructions != next.instructions,
            common_input_prefix: self
                .entries()
                .zip(next.entries())
                .take_while(|(a, b)| a.item == b.item)
                .count(),
            parts,
        }
    }
}

impl Snapshot {
    pub fn context(&self) -> &Context {
        &self.0
    }

    pub fn step<'a>(&self, model: &'a ModelInfo, effort: ReasoningEffort) -> Step<'a> {
        let input = self.0.entries().map(|entry| entry.item.clone()).collect();
        Step::new(model, effort, &self.0.instructions, input)
    }

    /// Compare against a captured full HTTP input array. Core's added instruction prefix
    /// and all other transport edits remain visible. This does not expand WS deltas.
    /// With identical items, an alignment cannot prove which source survived.
    pub fn compare_input(&self, received: &[Value]) -> serde_json::Result<Vec<InputChange>> {
        let planned = self
            .0
            .entries()
            .map(|e| serde_json::to_value(e.item))
            .collect::<Result<Vec<_>, _>>()?;
        // Intern by JSON equality so object key order is irrelevant. Retain every occurrence.
        let mut symbols = IndexSet::new();
        let ids: Vec<_> = planned
            .iter()
            .chain(received)
            .map(|v| symbols.insert_full(v).0)
            .collect();
        let (old, new) = ids.split_at(planned.len());
        Ok(capture_diff_slices(Algorithm::Myers, old, new)
            .into_iter()
            .filter(|op| op.tag() != DiffTag::Equal)
            .map(|op| InputChange {
                planned: op.old_range(),
                received: op.new_range(),
            })
            .collect())
    }
}
