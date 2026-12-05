# check: the committed art is sound. build: rebuild sheets and previews from sprites/.
# export: render the art again from its sources (needs local clones; see scripts/export.ts).
NODE ?= node

.PHONY: build check export
build:
	$(NODE) scripts/sheets.ts
check:
	$(NODE) scripts/check.ts
export:
	$(NODE) scripts/export.ts
	$(NODE) scripts/sheets.ts
