//! Bounded reference for explicit coverage profile negotiation; not a Wasm parser.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Profile { FunctionGetter32, LegacyMutable64, FullSiteGetter64 }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Export { FunctionGetter32, LegacyMutable64, FullSiteGetter64 }
fn admit(p: Profile, e: Export, exact_artifact: bool, independent_inventory: bool,
         manifest: bool, strict: bool) -> bool {
    if !exact_artifact || !independent_inventory { return false; }
    match (p, e) {
        (Profile::FunctionGetter32, Export::FunctionGetter32) => !manifest,
        (Profile::LegacyMutable64, Export::LegacyMutable64) => !strict && !manifest,
        (Profile::FullSiteGetter64, Export::FullSiteGetter64) => manifest,
        _ => false,
    }
}
#[test]
fn profile_cross_product() {
    use Profile::*;
    let profiles = [FunctionGetter32, LegacyMutable64, FullSiteGetter64];
    let exports = [Export::FunctionGetter32, Export::LegacyMutable64, Export::FullSiteGetter64];
    let mut accepted = 0;
    for (i, p) in profiles.into_iter().enumerate() {
        for (j, e) in exports.into_iter().enumerate() {
            for exact in [false, true] {
                for inventory in [false, true] {
                    for manifest in [false, true] {
                        for strict in [false, true] {
                            let expected = exact && inventory && i == j &&
                                match i { 0 => !manifest, 1 => !strict && !manifest, _ => manifest };
                            let actual = admit(p, e, exact, inventory, manifest, strict);
                            assert_eq!(actual, expected);
                            accepted += usize::from(actual);
                        }
                    }
                }
            }
        }
    }
    assert_eq!(accepted, 5);
}
