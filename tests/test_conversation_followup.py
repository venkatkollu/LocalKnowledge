from conftest import chat, active_index_with_corpus

from backend import answering


def _turns(question: str, answer: str) -> list[dict[str, str]]:
    return [
        {"role": "user", "content": question},
        {"role": "assistant", "content": answer},
    ]


def test_followup_uses_previous_turn(client, corpus, active_index_with_corpus):
    first = chat(client, "What optimizer does LoRA use?")
    assert first["evidence"]["decision"] != "abstain"

    follow = chat(
        client,
        "explain that in simple terms",
        history=_turns("What optimizer does LoRA use?", first["answer"]),
    )

    # The same question without history abstains; with it, the previous
    # grounded answer is context and the request is answerable.
    assert follow["evidence"]["decision"] != "abstain"
    assert follow["answer"]
    assert follow["question"] == "explain that in simple terms"


def test_followup_after_catalog_overview(client, corpus, active_index_with_corpus):
    first = chat(client, "what are all the documents about?")
    assert first["evidence"]["decision"] == "metadata_answer"

    follow = chat(
        client,
        "explain them in simple terms",
        history=_turns("what are all the documents about?", first["answer"]),
    )

    assert follow["evidence"]["decision"] != "abstain"
    assert "quick overview" not in follow["answer"].lower()


def test_standalone_questions_are_not_treated_as_followups():
    history = _turns("What optimizer does LoRA use?", "The paper uses AdamW.")

    assert answering._is_followup("explain them in simple terms", history)
    assert answering._is_followup("go on", history)
    # A self-contained question must keep its own search terms.
    assert not answering._is_followup("What does LoRA.pdf say about rank?", history)
    assert not answering._is_followup("explain them in simple terms", [])
