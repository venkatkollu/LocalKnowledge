//! Fast scoring primitives for Local KnowledgeOS retrieval.
//!
//! The Python retrieval layer sends JSON-encoded embeddings and candidate
//! texts here. Parsing and scoring run in Rust, so the hot dense scan never
//! builds Python float lists. If this extension is not installed the Python
//! layer falls back to NumPy / regex implementations with the same results.

use pyo3::prelude::*;
use std::collections::HashSet;

/// Cosine similarity of two equal-length vectors. Returns 0.0 for mismatched
/// or empty vectors and for zero-norm vectors.
pub fn cosine_similarity(query: &[f32], other: &[f32]) -> f32 {
    if query.is_empty() || query.len() != other.len() {
        return 0.0;
    }
    let mut dot = 0.0f64;
    let mut q_norm = 0.0f64;
    let mut o_norm = 0.0f64;
    for (a, b) in query.iter().zip(other.iter()) {
        let a = *a as f64;
        let b = *b as f64;
        dot += a * b;
        q_norm += a * a;
        o_norm += b * b;
    }
    let denom = (q_norm * o_norm).sqrt();
    if denom == 0.0 {
        0.0
    } else {
        (dot / denom) as f32
    }
}

/// Parse a JSON array of numbers into an `f32` vector. Empty or malformed
/// input yields `None`.
fn parse_embedding(raw: &str) -> Option<Vec<f32>> {
    if raw.is_empty() || raw == "[]" {
        return None;
    }
    serde_json::from_str::<Vec<f32>>(raw).ok()
}

/// Score one query embedding against many JSON-encoded embeddings.
pub fn cosine_json_vec(query: &[f32], embeddings: &[String]) -> Vec<f32> {
    embeddings
        .iter()
        .map(|raw| match parse_embedding(raw) {
            Some(vector) => cosine_similarity(query, &vector),
            None => 0.0,
        })
        .collect()
}

/// ASCII-alphanumeric lowercase tokens (`[a-z0-9_]+`), matching the Python
/// fallback in `backend/fastcore.py`.
fn tokens(text: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut current = String::new();
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            current.push(ch.to_ascii_lowercase());
        } else if !current.is_empty() {
            set.insert(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        set.insert(current);
    }
    set
}

/// Fraction of query terms present as whole tokens in each text.
pub fn lexical_overlap_vec(terms: &[String], texts: &[String]) -> Vec<f32> {
    if terms.is_empty() {
        return vec![0.0; texts.len()];
    }
    let wanted: Vec<String> = terms.iter().map(|t| t.to_ascii_lowercase()).collect();
    texts
        .iter()
        .map(|text| {
            let present = tokens(text);
            let matched = wanted.iter().filter(|term| present.contains(*term)).count();
            (matched as f32) / (wanted.len() as f32)
        })
        .collect()
}

#[pyfunction]
fn cosine_json(query: Vec<f32>, embedding_jsons: Vec<String>) -> Vec<f32> {
    cosine_json_vec(&query, &embedding_jsons)
}

#[pyfunction]
fn lexical_overlap(terms: Vec<String>, texts: Vec<String>) -> Vec<f32> {
    lexical_overlap_vec(&terms, &texts)
}

#[pyfunction]
fn backend() -> &'static str {
    "rust"
}

#[pymodule]
fn localrag_core(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(cosine_json, module)?)?;
    module.add_function(wrap_pyfunction!(lexical_overlap, module)?)?;
    module.add_function(wrap_pyfunction!(backend, module)?)?;
    module.add("__version__", env!("CARGO_PKG_VERSION"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cosine_handles_parallel_and_zero_vectors() {
        let score = cosine_similarity(&[1.0, 0.0], &[1.0, 0.0]);
        assert!((score - 1.0).abs() < 1e-6);
        assert_eq!(cosine_similarity(&[1.0, 0.0], &[0.0, 1.0]), 0.0);
        assert_eq!(cosine_similarity(&[0.0, 0.0], &[1.0, 0.0]), 0.0);
        assert_eq!(cosine_similarity(&[1.0], &[1.0, 2.0]), 0.0);
    }

    #[test]
    fn cosine_json_scores_embeddings_and_skips_bad_rows() {
        let scores = cosine_json_vec(
            &[1.0, 0.0],
            &[
                "[1.0, 0.0]".to_string(),
                "[0.0, 1.0]".to_string(),
                "not json".to_string(),
                "[]".to_string(),
            ],
        );
        assert_eq!(scores.len(), 4);
        assert!((scores[0] - 1.0).abs() < 1e-6);
        assert!(scores[1].abs() < 1e-6);
        assert_eq!(scores[2], 0.0);
        assert_eq!(scores[3], 0.0);
    }

    #[test]
    fn lexical_overlap_counts_whole_tokens() {
        let scores = lexical_overlap_vec(
            &["lora".to_string(), "cat".to_string()],
            &[
                "LoRA freezes weights; education is different".to_string(),
                "cats have whiskers".to_string(),
            ],
        );
        assert!((scores[0] - 0.5).abs() < 1e-6);
        assert_eq!(scores[1], 0.0);
    }
}
