//! Independent Core primitives. No application state or automatic generation.
pub mod context;
pub mod select_context;
mod step;
pub use step::{Reply, Step};
pub mod mind;
pub mod letter;
pub mod tools;
mod clock;
mod wait;
mod files;
mod write_file;
mod patch;
mod view_image;
mod terminal;
mod web_search;
mod http_request;
mod input;
mod dispatch;
