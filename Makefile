# check: the committed art is sound. sheets: rebuild previews from sprites/.
# export: render the art again from its sources (needs local clones; see scripts/export.ts).
NODE ?= node

.PHONY: check sheets export
check:
	$(NODE) scripts/check.ts
sheets:
	$(NODE) scripts/sheets.ts
export:
	$(NODE) scripts/export.ts
	$(NODE) scripts/sheets.ts
