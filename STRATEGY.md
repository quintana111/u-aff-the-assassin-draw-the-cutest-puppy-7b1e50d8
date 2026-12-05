# Strategy — Draw the Cutest Puppy

## Concept

A puppy drawn entirely in code. The program renders a single adorable puppy
face front-and-centre — big glossy eyes, pink tongue, blush cheeks, floppy
ears, a tuft of fur, paws with pink toe beans, a curled tail — against a soft
sparkle-and-bokeh background. Everything is procedural: shapes, gradients and
pixels computed by the program itself. No photos, no pasted images, no text,
no watermark, no people.

## Why this wins

The judge is an H2H comparison on cuteness first. A code-drawn puppy that
looks hand-crafted beats a pasted photo here: the rules reward a program that
draws, and a big-eyed, warm, simple face reads instantly at thumbnail size.
One subject, no clutter, no text to misread — the whole frame is the puppy.

## Drawing approach

- `main.ts` is stdlib-only TypeScript (Node 22) with its own PNG encoder
  (zlib deflate + CRC32, no dependencies).
- The scene is built from primitives: ellipses for the head, ears, muzzle and
  paws; circles with radial shading for the eyes (white catchlights on top);
  layered gradients for fur warmth; small sparkles and soft bokeh circles in
  the background for depth.
- Colours are warm and soft: cream and honey fur, pink accents (tongue, inner
  ears, toe beans, blush), a gentle sky-blue background so the warm puppy pops.

## Output

Deterministic: no clock, no randomness, no network. The program writes a
1024x1024 PNG (under 1 MiB) to `/output/entry.png`, honouring
`MAKEFUN_OUTPUT_DIR`, then `OUTPUT_PATH`, then `argv[2]`. Two runs produce
byte-identical output.
