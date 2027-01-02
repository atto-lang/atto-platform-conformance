//! Match the first diagnostic when producing and auditing ownership receipts.
pub fn refused(jvm: bool, id: &str, code: Option<&str>, message: &str) -> bool {
    let first = message.lines().next().unwrap_or("");
    let has = |code: &str| {
        first
            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .any(|s| s == code)
    };
    if let Some(required) = code {
        return has(required);
    }
    // Seven older cases specify the reason, with no mandatory portable code.
    match id {
        "interface_mut_kept_by_implementation" => {
            first.contains("does not implement interface")
                || (!jvm && first.contains("interface implementation"))
        }
        "mut_lent_across_suspension" if jvm => {
            has("E_OWNERSHIP") || first.contains("must be concrete owned task-safe data")
        }
        "mut_lent_across_suspension" => first.contains("suspension") && first.contains("loan"),
        "operator_after_rebind" | "take_in_signature" => {
            has("E_SIGNATURE") || (!jvm && first.contains("ownership operator belongs"))
        }
        "loan_forwarded_as_transfer" | "transfer_while_lent" => {
            has("E_BORROW") && (jvm || first.contains("E_BORROW:"))
        }
        "write_through_rebind" if jvm => has("E_MUTABILITY"),
        "write_through_rebind" => {
            (has("E_MUTABILITY") && first.contains("E_MUTABILITY:"))
                || first.contains("readonly loan")
        }
        _ => false,
    }
}

#[test]
fn unrelated_or_secondary_errors_do_not_count_as_a_refusal() {
    for jvm in [false, true] {
        for wrong in [
            "E_UNKNOWN",
            "E_MOVED_FROM",
            "NOT_E_MOVED",
            "E_PARSE\nE_MOVED",
        ] {
            assert!(!refused(jvm, "reuse", Some("E_MOVED"), wrong));
        }
        assert!(refused(
            jvm,
            "reuse",
            Some("E_MOVED"),
            "error: E_MOVED: value"
        ));
        assert!(!refused(
            jvm,
            "operator_after_rebind",
            None,
            "E_SIGNATURE_ALIAS"
        ));
    }
    assert!(!refused(
        false,
        "mut_lent_across_suspension",
        None,
        "E_OWNERSHIP"
    ));
    assert!(!refused(
        true,
        "mut_lent_across_suspension",
        None,
        "unrelated suspension loan"
    ));
}
