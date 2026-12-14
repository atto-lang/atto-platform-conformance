# Java opt-in implicit local loan corpus witness

This adapter uses the production parser, opt-in `parseAndTypeCheckImplicitLocalLoansV1`, and real JVM guest execution via the existing one-shot checked-AST lease. It leaves the unversioned legacy adapter intact. Negative checks require semantic ownership diagnostics, not parser failures; they are checked before guest execution, not an independent native codegen/no-artifact proof. All 19 canonical sources and expected values/categories are unchanged. This is an opt-in profile, not general CLI, native AOT or cross-backend qualification.
