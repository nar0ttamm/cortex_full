# Part F — Knowledge and retrieval

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

There are two systems. They are not the same screen.

## 1. Project catalog (`knowledge_bases` + `kb_products`)

**What it is.** Structured rows: unit or configuration name, property type, location, price range, size, possession. API: `backend/routes/knowledgeBase.js` (`GET/POST /v1/kb`, `/v1/kb/products`).

**Ingest.** CRM project wizard and product POST/PATCH. Not file chunking. The setup step “Project inventory” is `COUNT(*) FROM kb_products`, not documents (`workspace.js`).

**How a call uses it.**

- Before the call, `selectProducts` (`backend/services/productSelector.js`) picks up to 5 rows for the lead’s project and puts them on `call_brief.initial_products`.
- `bot.py` `_format_product_list` prints them under “PROPERTIES TO DISCUSS” with the line “Koi product invent mat karo.”
- During the call, tool `search_project_products` runs SQL `searchProducts`, limit 5, and the bot returns at most 3 lines.
- If the tool HTTP fails, the bot tells the model the lookup is down and **not** to say that nothing matched (`handle_search_products`).
- If the filter matches nothing, the bot returns a Hindi “no matching property” sentence. The model can tell “none” from “error” because the strings differ. **VERIFIED.**

**Text vs structured.** The database row is structured. The model only sees text lines (name, type, location, price, size, possession). It does not receive JSON fields as a schema it must fill. Price is a string `price_range`, not a number the code compares.

`knowledge_bases.company_instructions` is loaded into the brief and then dropped by `build_system_prompt` (Part E). `brand_voice` and `calling_rules` are included, truncated.

## 2. Document search (`kb_documents` + `kb_chunks`)

**Ingest.** `POST /v1/kb/documents/upload` (`backend/routes/knowledgeDocuments.js`, `backend/services/kbIngest.js`).

| Rule | Value | Evidence |
|---|---|---|
| Max upload | 4 MB (`MAX_UPLOAD_BYTES`) | `kbIngest.js` |
| Bucket setting in SQL | 25 MB | `20261203` storage bucket. The API is stricter. |
| MIME | PDF, DOCX, TXT, MD, CSV | `ALLOWED_MIME` |
| PDF with no text layer | 422, no OCR | `kbIngest.js` (voice audit; the 422 path was not re-read this pass). **INFERRED** from that function’s known branch. |
| Chunk size | 1400 characters, overlap 180, max 400 chunks, drop pieces under 40 characters | `backend/services/kbText.js` `chunkText` |
| Headings | A markdown `#` heading or an ALL CAPS line ending with `:` sticks to following chunks | `chunkText` |
| Embeddings | Only if `KB_EMBEDDINGS_PROVIDER=openai`. Model `text-embedding-3-small`. | `kbIngest.js` |
| Search | Postgres `to_tsquery('simple', ...)` OR `extensions.word_similarity(question, content) > 0.35` | `kbIngest.js` line 270 |
| Dictionary | `simple`, not `english` and not a Hindi configuration | same query |
| Hindi tokens | `searchTerms` keeps Unicode letters and strips a short Hindi stopword list (`kya`, `hai`, `nahi`, …) | `kbText.js` |
| Call-time limit | 4 chunks, excerpt about 700 characters, bot shows 3 | `callTools.js` `lookup-knowledge`, `bot.py` |

**Scopes.** Tenant, one project, or a campaign. Kinds on the Knowledge page: Facts, Sales instructions, Restrictions. The prompt says sales instructions and restrictions are not facts. Retrieval filtering by kind was not re-read. **UNKNOWN** whether a “restrictions” chunk can be returned as a verified excerpt.

**Campaign brief.** `refreshKnowledgeBrief` writes up to about 3500 characters into `campaigns.knowledge_brief` (`kbIngest.js`). The prompt then includes the first 1200.

## Retrieval quality

| Case | Behavior |
|---|---|
| Matches | Bot prefixes “Verified excerpts only” and says if they do not answer, tell the caller you will confirm. |
| No row over the threshold | “No verified fact found. Say you will confirm and arrange a follow-up. Do not guess.” |
| Tool HTTP failure | Same as not found (`if not result.get("ok") or not chunks`). The model **cannot** tell “index down” from “nothing in the file” on this tool. It can tell them apart on product search. |
| Ranking | FTS match OR trigram `> 0.35`, plus a score expression `word_similarity`. No second-stage reranker. No minimum FTS rank separate from the 0.35 trigram gate. |
| Empty knowledge base | Same “no verified fact” string. |
| Hallucination guard | Prompt only. No post-check that the spoken price appeared in a chunk. |

`simple` FTS does not stem Hindi. A Devanagari PDF can be chunked and searched by exact tokens if the PDF has a text layer. A scanned Hindi brochure fails at ingest (no OCR). A Hinglish Latin-script document can match the stopword list and the trigram. Quality on long Hindi documents was not measured. **UNKNOWN** as a score. The mechanism does not translate documents.

## Inventory and the agent

The agent does not query availability as a live count. `possession_status` and `price_range` are whatever was typed into `kb_products`. Nothing in the search path was seen that filters “sold” vs “available” unless that word is in the text and the model or the `possession` filter uses it. **INFERRED** from the columns printed in `_format_product_list`. A status column that is not passed into the prompt is invisible to the model.
