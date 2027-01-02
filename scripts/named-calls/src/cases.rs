//! Ordered Atto call fixtures. Stable order also keeps round-robin shards reproducible.
use serde_json::{json, Value};

const REGISTRY: &str = include_str!("../../../conformance/single-line-named-calls-v1.json");

pub fn generate(profile: &str) -> Vec<Value> {
    match profile {
        "base" => base_cases(),
        "expanded" => {
            let mut suite = base_cases();
            digit_cases(&mut suite, "abcd");
            suite
        }
        "shared" => {
            let mut suite = Vec::new();
            for label in [
                "expanded",
                "expressions",
                "defaults",
                "diagnostics",
                "bindings",
                "constructors",
                "methods",
                "contexts",
            ] {
                for mut case in generate(label) {
                    case["id"] = Value::String(format!("{label}-{}", case["id"].as_str().unwrap()));
                    suite.push(case);
                }
            }
            suite
        }
        "contexts" => context_cases(),
        "inference" => inference_cases(),
        "dispatch" => dispatch_cases(false),
        "inheritance" => dispatch_cases(true),
        "methods" => method_cases(),
        "bindings" => binding_cases(),
        "constructors" => constructor_cases(),
        "expressions" => expression_cases(),
        "diagnostics" => diagnostic_cases(),
        "defaults" => default_cases(),
        _ => panic!("unknown named call profile {profile:?}"),
    }
}

fn accepted(id: &str, source: String, control: String, decimal: &str) -> Value {
    json!({
        "id": id, "source": source, "control": control,
        "expected": {"kind": "return-i64", "decimal": decimal}
    })
}

fn rejected(id: &str, source: String) -> Value {
    json!({
        "id": id, "source": source,
        "expected": {"kind": "semantic-or-syntax-rejection", "artifact": false}
    })
}

fn line(id: &str, prefix: &str, args: &str, control: &str, decimal: &str) -> Value {
    accepted(
        id,
        format!("{prefix} {args}\n}}"),
        format!("{prefix}({control});}}"),
        decimal,
    )
}

fn base_cases() -> Vec<Value> {
    let mut registry: Value = serde_json::from_str(REGISTRY).expect("valid named call registry");
    let Value::Array(mut suite) = registry["cases"].take() else {
        panic!("expected named call registry cases");
    };
    let (base, _) = suite[0]["source"]
        .as_str()
        .unwrap()
        .split_once("return connect ")
        .unwrap();
    let prefix = format!("{base}return connect");
    for (id, args, control) in [
        (
            "mixed-literal",
            " \"api.com\" port: 443",
            "\"api.com\", port: 443",
        ),
        ("mixed-pun", " \"api.com\" :port", "\"api.com\", :port"),
        (
            "mixed-equals",
            " \"api.com\" port=443",
            "\"api.com\", port=443",
        ),
        (
            "indented",
            "\n    host: \"api.com\"\n    port: 443",
            "host: \"api.com\", port: 443",
        ),
        ("indented-pun", "\n    :port\n    :host", ":port, :host"),
        (
            "indented-mixed",
            "\n    :host\n    port=443",
            ":host, port=443",
        ),
    ] {
        suite.push(accepted(
            id,
            format!("{prefix}{args}\n}}"),
            format!("{prefix}({control});\n}}"),
            "443",
        ));
    }
    digit_cases(&mut suite, "abc");
    suite
}

fn permutations(names: &str) -> Vec<String> {
    if names.is_empty() {
        return vec![String::new()];
    }
    let mut orders = Vec::new();
    for (index, name) in names.char_indices() {
        let mut rest = names.to_owned();
        rest.remove(index);
        for suffix in permutations(&rest) {
            orders.push(format!("{name}{suffix}"));
        }
    }
    orders
}

const STYLES: [char; 3] = ['c', 'e', 'p'];

fn argument(name: &str, value: u8, style: usize) -> String {
    match STYLES[style] {
        'c' => format!("{name}: {value}"),
        'e' => format!("{name}={value}"),
        'p' => format!(":{name}"),
        _ => unreachable!(),
    }
}

fn digit_argument(name: char, style: usize) -> String {
    argument(&name.to_string(), name as u8 - b'a' + 1, style)
}

fn digit_cases(suite: &mut Vec<Value>, names: &str) {
    let four = names == "abcd";
    let prefix = if four {
        "fnc digits(int a, int b, int c, int d): int { return a*1000+b*100+c*10+d; } \
         pub fnc main(): int { val a=1; val b=2; val c=3; val d=4; val extra=5; return digits"
    } else {
        "fnc digits(int a, int b, int c): int { return a * 100 + b * 10 + c; } \
         pub fnc main(): int { val a = 1; val b = 2; val c = 3; return digits"
    };
    for order in permutations(names) {
        for index in 0..27 {
            let mut styles = vec![index / 9, index / 3 % 3, index % 3];
            if four {
                // Each input can be recovered from the other two and the sum mod 3.
                styles.push(styles.iter().sum::<usize>() % 3);
            }
            let label: String = styles.iter().map(|&i| STYLES[i]).collect();
            let args: Vec<_> = order
                .chars()
                .zip(styles)
                .map(|(name, style)| digit_argument(name, style))
                .collect();
            if four {
                suite.push(line(
                    &format!("four-{order}-{label}"),
                    prefix,
                    &args.join(" "),
                    &args.join(", "),
                    "1234",
                ));
            } else {
                suite.push(accepted(
                    &format!("digits-{order}{label}"),
                    format!("{prefix} {}\n}}", args.join(" ")),
                    format!("{prefix}({});\n}}", args.join(", ")),
                    "123",
                ));
            }
        }
        if four {
            for (style, label) in STYLES.iter().enumerate() {
                let first: Vec<_> = order
                    .chars()
                    .take(3)
                    .map(|n| digit_argument(n, style))
                    .collect();
                let args = first.join(" ");
                let extra = argument("extra", 5, style);
                let duplicate = digit_argument(order.chars().next().unwrap(), (style + 1) % 3);
                for (fault, call) in [
                    ("missing", args.clone()),
                    ("unknown", format!("{args} {extra}")),
                    ("duplicate", format!("{args} {duplicate}")),
                ] {
                    suite.push(rejected(
                        &format!("four-{fault}-{order}-{label}"),
                        format!("{prefix} {call}\n}}"),
                    ));
                }
            }
        }
    }
}

fn expression_cases() -> Vec<Value> {
    let prefix = "fnc four(): int {return 4;} fnc f(int a,int b):int{return a*10+b;} \
                  pub fnc main():int{val a=4; val b=2; return f";
    let mut suite = Vec::new();
    for (kind, value) in [
        ("variable", "a"),
        ("call", "four()"),
        ("arithmetic", "a + 1 - 1"),
    ] {
        for (style, second) in [("colon", "b: 2"), ("equals", "b=2"), ("pun", ":b")] {
            suite.push(line(
                &format!("prefix-{kind}-{style}"),
                prefix,
                &format!("{value} {second}"),
                &format!("{value}, {second}"),
                "42",
            ));
        }
    }
    for (id, call, control) in [
        ("nested-first", "a: (f a=0 b: 4) :b", "a: f(a=0, b: 4), :b"),
        ("nested-last", ":a b=(f a=0 :b)", ":a, b=f(a=0, :b)"),
        (
            "nested-both",
            "a=(f a=0 b=4) b: (f a=0 b=2)",
            "a=f(a=0,b=4), b: f(a=0,b=2)",
        ),
    ] {
        suite.push(line(id, prefix, call, control, "42"));
    }
    suite
}

fn context_cases() -> Vec<Value> {
    let main = "pub fnc main(): int { val host = \"api.com\"; val port = 443;\n";
    let statement = format!("fnc connect(string host, int port): void {{ return; }}\n{main}");
    let initializer = format!(
        "fnc connect(string host, int port): int {{ \
        if (host == \"api.com\") {{ return port; }} return 0; }}\n{main}val result = "
    );
    let mut suite = Vec::new();
    for (name, host, port) in [
        ("explicit", "host: \"api.com\"", "port: 443"),
        ("mixed", ":host", "port: 443"),
        ("puns", ":host", ":port"),
        ("equals", "host=\"api.com\"", "port=443"),
    ] {
        for (kind, prefix, result) in [
            ("statement", &statement, "port"),
            ("initializer", &initializer, "result"),
        ] {
            suite.push(accepted(
                &format!("{kind}-{name}"),
                format!("{prefix}connect {host} {port}\nreturn {result};}}"),
                format!("{prefix}connect({host}, {port});\nreturn {result};}}"),
                "443",
            ));
        }
    }
    let prefix = format!("fnc check(bool ok, int port): int {{ if (ok) {{return port;}} return 0; }}\n{main}return check");
    suite.push(line(
        "equals-with-equality",
        &prefix,
        "ok=host == \"api.com\" :port",
        "ok=host == \"api.com\", :port",
        "443",
    ));
    suite
}

fn inference_cases() -> Vec<Value> {
    let prefix = "fnc pick<T,U>(T first, U second): U { return second; } \
                  pub fnc main(): int { val first=\"api.com\"; val second=true; if ((pick";
    let suffix = ")) {return 42;} return 0;}";
    let mut suite = Vec::new();
    for (style, args, control, result) in [
        (
            "mixed",
            "second: true first=\"api.com\"",
            "second: true, first=\"api.com\"",
            "42",
        ),
        ("puns", ":second :first", ":second, :first", "42"),
        (
            "override",
            "second=false :first",
            "second=false, :first",
            "0",
        ),
    ] {
        suite.push(accepted(
            &format!("two-types-{style}"),
            format!("{prefix} {args}{suffix}"),
            format!("{prefix}({control}){suffix}"),
            result,
        ));
    }
    suite
}

fn dispatch_cases(inherited: bool) -> Vec<Value> {
    let combine = "combine(int tens, int units): bool { return tens*10 + units == 42; }";
    let base = format!("define class Base as pub {combine} end ");
    let counter =
        "define class Counter as final int offset; constructor(int n) { self.offset=n; } \
                   pub read(): bool { return self.offset == 42; } ";
    let factory =
        "fnc make(int tens, int units): Counter { return new Counter(tens*10 + units); } ";
    let overload = "pub static fnc make(int n): Counter { return new Counter(0); } ";
    let main = "pub fnc main(): int { val units=2; val tens=4; ";
    let mut suite = Vec::new();
    for (id, declarations, callee) in [
        ("inherited", format!("{base}define class Child extends Base as end "), "c.combine"),
        ("inherited-overload", format!("{base}define class Child extends Base as pub combine(int n): int {{ return 0; }} end "), "c.combine"),
        ("class-static", format!("define class Box as pub static fnc {combine} end "), "Box.combine"),
        ("static-factory", format!("{counter}pub static {factory}end "), "Counter.make"),
        ("overloaded-static-factory", format!("{counter}pub static {factory}{overload}end "), "Counter.make"),
        ("free-factory", format!("{counter}end {factory}"), "make"),
    ] {
        if inherited != id.starts_with("inherited") {
            continue;
        }
        let mut prefix = format!("{declarations}{main}");
        if inherited {
            prefix.push_str("val c=new Child(); ");
        }
        let suffix = if id.contains("factory") {
            prefix.push_str("val c=");
            "; if (c.read()) {return 42;} return 0;}"
        } else {
            prefix.push_str("if ((");
            ")) {return 42;} return 0;}"
        };
        for (style, args, control) in [
            ("mixed", "units=2 tens:4", "units=2,tens:4"),
            ("puns", ":units :tens", ":units,:tens"),
        ] {
            suite.push(accepted(&format!("{id}-{style}"), format!("{prefix}{callee} {args}{suffix}"),
                format!("{prefix}{callee}({control}){suffix}"), "42"));
        }
    }
    suite
}

fn default_cases() -> Vec<Value> {
    let mut suite = Vec::new();
    for (kind, param, test, supplied) in [
        ("bool", "bool ok? = true", "ok", "ok=false"),
        (
            "string",
            "string host? = \"api.com\"",
            "host == \"api.com\"",
            "host=\"local\"",
        ),
    ] {
        let prefix = format!(
            "fnc check({param}, int n): int {{if ({test}) {{return n;}} return 0;}} \
                              pub fnc main():int{{val n=42; return check"
        );
        for (name, args, result) in [
            ("implicit", vec!["n: 42"], "42"),
            ("pun", vec![":n"], "42"),
            ("override", vec![":n", supplied], "0"),
        ] {
            suite.push(line(
                &format!("default-{kind}-{name}"),
                &prefix,
                &args.join(" "),
                &args.join(", "),
                result,
            ));
        }
    }
    suite
}

fn diagnostic_cases() -> Vec<Value> {
    let prefix = "fnc f(int a, int b):int{return a*10+b;} pub fnc main():int{return f";
    let mut suite = Vec::new();
    for (code, call) in [
        ("UNKNOWN", "a: 4 extra=2"),
        ("DUPLICATE", "a: 4 a=2"),
        ("MISSING", "a: 4"),
        ("ORDER", "a: 4, 2"),
    ] {
        let mut case = rejected(
            &format!("diagnostic-{}", code.to_lowercase()),
            format!("{prefix} {call};}}"),
        );
        case["expected"]["code"] = Value::String(format!("E_NAMED_{code}"));
        suite.push(case);
    }
    suite
}

fn method_cases() -> Vec<Value> {
    let mut suite = Vec::new();
    for (id, prefix, call, control) in [
        (
            "method",
            "define class Counter as pub add(int n): int { return n+1; } end \
                    pub fnc main(): int { val c=new Counter(); return c.add",
            " n: 41",
            "(n: 41)",
        ),
        (
            "grouped",
            "fnc f(int a,int b):int{return a*10+b;} pub fnc main():int{return (f",
            " b=1 a: 4) + 1",
            "(b=1,a:4)) + 1",
        ),
        (
            "bool",
            "fnc f(bool ok, int n):int{ if (ok) {return n;} return 0;} \
                  pub fnc main():int{val bool ok=true;return f",
            " :ok n=42",
            "(:ok,n=42)",
        ),
    ] {
        suite.push(accepted(
            id,
            format!("{prefix}{call};}}"),
            format!("{prefix}{control};}}"),
            "42",
        ));
    }
    suite
}

fn binding_cases() -> Vec<Value> {
    let prefix = "fnc identity<T>(T value): T { return value; } \
                  pub fnc main(): int { val value = 42; return identity";
    let mut suite = Vec::new();
    for (style, arg) in [
        ("colon", "value: 42"),
        ("pun", ":value"),
        ("equals", "value=42"),
    ] {
        suite.push(line(&format!("generic-{style}"), prefix, arg, arg, "42"));
    }
    for (name, params, call, control) in [
        ("trailing", "int a, int b? = 2", "a: 4", Some("a:4")),
        ("leading", "int a? = 4, int b", "b=2", Some("b=2")),
        ("supplied", "int a, int b? = 0", "b=2 a:4", Some("b=2,a:4")),
        ("missing-required", "int a, int b? = 2", "b=2", None),
        ("unknown-label", "int a, int b? = 2", "c=4", None),
    ] {
        let id = format!("default-{name}");
        let prefix = format!(
            "fnc combine({params}): int {{return a*10+b;}} pub fnc main():int{{return combine"
        );
        suite.push(match control {
            Some(args) => line(&id, &prefix, call, args, "42"),
            None => rejected(&id, format!("{prefix} {call}\n}}")),
        });
    }
    suite
}

fn constructor_cases() -> Vec<Value> {
    let prefix =
        "define class Counter as final int offset; constructor(int start){self.offset=start;} \
                  pub read():int{return self.offset;} end pub fnc main():int{val start=42; val c=";
    let suffix = "return c.read();}";
    let mut suite = Vec::new();
    for (id, call, actual) in [
        ("pun", "new Counter :start", Some("start")),
        ("prefix", "new Counter start: 42", Some("42")),
        ("virtual", "Counter::new start=42", Some("42")),
        ("indented", "new Counter\n    start=42", Some("42")),
        ("field-name", "new Counter offset=42", None),
        ("duplicate", "new Counter start=42 start: 1", None),
    ] {
        let source = format!("{prefix}{call}\n{suffix}");
        suite.push(match actual {
            Some(value) => accepted(
                id,
                source,
                format!("{prefix}new Counter({value});{suffix}"),
                "42",
            ),
            None => rejected(id, source),
        });
    }
    suite
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{HashMap, HashSet};

    fn check_profile(profile: &str, total: usize, controls: usize) -> Vec<Value> {
        let suite = generate(profile);
        assert_eq!(suite.len(), total, "{profile}");
        for key in ["id", "source"] {
            let unique: HashSet<_> = suite
                .iter()
                .map(|case| case[key].as_str().unwrap())
                .collect();
            assert_eq!(unique.len(), total, "{profile} duplicate {key}");
        }
        let mut paired = 0;
        for case in &suite {
            if let Some(control) = case.get("control") {
                paired += 1;
                assert_ne!(&case["source"], control, "{}", case["id"]);
                assert_eq!(case["expected"]["kind"], "return-i64");
            } else {
                assert_eq!(case["expected"]["artifact"], false);
            }
        }
        assert_eq!(paired, controls, "{profile} control count");
        suite
    }

    #[test]
    fn unique_programs_and_controls() {
        check_profile("base", 194, 181);
    }

    #[test]
    fn additional_profiles() {
        for (profile, total, controls) in [
            ("diagnostics", 4, 0),
            ("defaults", 6, 6),
            ("expressions", 12, 12),
            ("bindings", 8, 6),
            ("constructors", 6, 4),
            ("methods", 3, 3),
            ("contexts", 9, 9),
            ("dispatch", 8, 8),
            ("inheritance", 4, 4),
            ("inference", 3, 3),
        ] {
            check_profile(profile, total, controls);
        }
    }

    #[test]
    fn shared_matrix() {
        check_profile("shared", 1106, 869);
    }

    #[test]
    fn four_slot_coverage() {
        let suite = check_profile("expanded", 1058, 829);
        let mut by_order = HashMap::<&str, Vec<&str>>::new();
        for case in &suite {
            let id = case["id"].as_str().unwrap();
            if let (Some(rest), Some(_)) = (id.strip_prefix("four-"), case.get("control")) {
                let (order, styles) = rest.split_once('-').unwrap();
                by_order.entry(order).or_default().push(styles);
            }
        }
        assert_eq!(by_order.len(), 24);
        for (order, samples) in by_order {
            // Dropping each slot in turn checks all four combinations of three slots.
            for index in 0..4 {
                let triples: HashSet<_> = samples
                    .iter()
                    .map(|styles| {
                        let mut triple = styles.to_string();
                        triple.remove(index);
                        triple
                    })
                    .collect();
                assert_eq!(triples.len(), 27, "{order} omitting slot {index}");
            }
        }
    }
}
