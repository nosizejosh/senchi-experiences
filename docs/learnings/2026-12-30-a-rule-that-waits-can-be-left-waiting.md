## 2026-12-30 — A rule that waits can be left waiting (#1298)

R23 said it waited for the atlas after the atlas answered it. The test for that read any function declared `(_: Ask)` as having nothing to give, and `atlasCoverage(_: Ask)` returns a figure: the name of an argument is not what a function does. It now reads "nothing" only from a body that returns `no()` lines and no more.
