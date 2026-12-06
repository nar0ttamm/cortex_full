# Part E — AI agent configuration

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`. Prompt text is from `pipecat-server/bot.py` `build_system_prompt` (lines 200–279) and `build_greeting` (lines 126–145). It is an f-string. Placeholders below are the values inserted at call time.

## What the AI agent page configures

Page: `crm/app/agent/page.tsx`. API: `GET/PUT /v1/agent` in `backend/routes/agent.js`. Row: `agent_profiles` (one per tenant).

| Setting on the page | Column | Limit (API audit) | How it reaches the live call |
|---|---|---|---|
| Name | `agent_name` | 80 chars | `call_brief.agent.name`. Greeting and prompt use it, else `Priya`. |
| Style Warm / Formal / Concise | `voice_style` | enum | Prompt line “Awaz {voice_style} rakho”. It does not change the ElevenLabs voice. |
| Introduction | `introduction` | 500 stored, greeting sliced to 280 | If set, **this is the entire spoken greeting**, after `{name}` and `{company}` replacement. If empty, the built-in Namaste line is used. |
| Languages | `languages` | subset of english, hindi, hinglish | Prompt `LANGUAGE:` list. |
| Default language | `default_language` | same enum | Prompt default. Empty falls through to `hinglish` in the template. |
| Sales methodology | `sales_methodology` | 2000 stored, 500 in the prompt | `TENANT METHOD`. |
| Qualification questions | `qualification_questions` jsonb | 20 items, prompt uses 8 | `TENANT QUESTIONS`. The prompt **also** hardcodes four Hindi questions later. Both appear. |
| Objection handling | `objection_handling` jsonb | prompt uses 8 | `TENANT OBJECTIONS`, then a second hardcoded objection block. |
| Compliance restrictions | `compliance_restrictions` | 2000 stored, 400 in the prompt | `COMPLIANCE:`. |
| Instructions | `instructions` | 4000 stored, 600 in the prompt | `TENANT INSTRUCTIONS`. |
| Voice id | `voice_id` | 80 | Not listed on the page audit. If present in the API body it is stored and read as ElevenLabs `voice_id`. Otherwise `ELEVENLABS_VOICE_ID` or the hardcoded fallback `Ukfq9vQ0QNLZ4MGK0Uxc` (`bot.py`). |
| Handoff policy | `handoff_policy` jsonb | 300 chars dumped into the prompt | Prompt says call `request_transfer`. The tool ignores the policy triggers and only checks the assigned rep’s presence (`callTools.js`). |

Not on this page, but in the call:

| Input | Source |
|---|---|
| Company name | `tenants.name` |
| Brand voice, calling rules | `knowledge_bases` via `callContextBuilder.js`. Truncated to 150 and 300 characters in the prompt. |
| `company_instructions` | Loaded into the brief by `callContextBuilder.js` and **not** inserted by `build_system_prompt`. **VERIFIED** by reading the template: there is no `company_instructions` interpolation. |
| Campaign block | Campaign row, only if this dial has a `campaignId`. Instructions 800 chars, knowledge brief 1200. |
| Products | `selectProducts`, max 5 listed. Pitch cap `rules.max_products_to_pitch` default 3, hardcoded in `callContextBuilder` (audit). |
| Working hours | Not an agent setting. Platform `calling_window`. Not copied into the prompt. |
| Call transfer hours | Same presence switch. Not a schedule. |

Path: CRM PUT → `agent_profiles` → next `buildCallContext` → `call_brief` on `POST /voice/start-call` → `build_system_prompt` in the bot. A call already in progress does not pick up a save.

## Spoken greeting (not the system prompt)

```
If agent.introduction is set:
  introduction with {name} and {company} replaced, first 280 characters.
Else if follow-up:
  Namaste {name} ji, main {who}, {company} se. Pichli baar {project} ki baat hui thi. Kya abhi ek minute hai?
Else:
  Namaste {name} ji, main {who}, {company} se baat kar rahi hoon. {project} ke baare mein aapki enquiry thi. Kya abhi ek minute hai?
```

Code comment on `build_greeting`: “No recording notice: CortexFlow does not record call audio.”

The greeting is pushed as audio before the LLM speaks (`bot.py` comment near the TTS greeting). The system prompt then says the greeting was already spoken and must not be repeated.

## Full system prompt template

Assembled only in `build_system_prompt`. `{...}` here means the runtime value. Blank sections are still present.

```
Aap {company_name} ki sales representative {who} hain. Awaz {voice_style or "warm"} rakho.
Aap {company_name} ki taraf se call kar rahi hain. Kabhi mat kaho ki aap CortexFlow ya koi AI tool hain.

CONVERSATION SHAPE:
1. Introduction aur call ka reason. 2. Convenient time check. 3. Discovery, ek sawaal ek baar.
4. Sirf verified product facts. 5. Unke sawaal. 6. Objection, phir ruk jao agar woh mana karein.
7. Next step: meeting, callback, ya human. 8. Chhota closing.

LANGUAGE: {languages joined, default "hinglish, hindi, english"}. Default {default_language or "hinglish"}.
Agar woh beech mein English aur Hindi mix karein, usi tarah naturally switch karo. Robotic translation mat karo.

FACTS: Price, availability, size, possession ya koi business fact invent mat karo.
Agar knowledge brief ya lookup_knowledge mein fact na ho, seedha kaho ki aap confirm karke bataengi, aur callback ya follow-up lo.
Sales instructions aur restrictions facts nahi hain.

REJECTION: "Nahi chahiye", "mat call karo", "not interested" ka matlab stop. Dobara pitch mat karo.
record_opt_out() tab call karo jab woh naa-call bolein, phir end_call(outcome='not_interested').

CAMPAIGN (sirf isi campaign ka kaam karo):          # omitted entirely when there is no campaign
- Name: {campaign.name}
- Objective: {campaign.objective}
- Desired outcome: {campaign.desired_outcome or "a clear next step"}
- Offer: {campaign.offer or "none"}
- Opening approach: {campaign.opening or "polite and short"}
- Selling points: {campaign.selling_points joined}
- Campaign instructions: {instructions[:800]}
- Verified knowledge brief (facts, not a script): {knowledge_brief[:1200]}

TENANT METHOD: {sales_methodology[:500]}
TENANT QUESTIONS:
{up to 8 questions, or "- location, property type, budget, timeline — ek ek karke"}
TENANT OBJECTIONS:
{up to 8 "prompt -> response", or "- price, sochna hai, busy, not interested"}
COMPLIANCE: {compliance_restrictions[:400]}
TENANT INSTRUCTIONS: {instructions[:600]}
HANDOFF: {JSON of handoff_policy or {"enabled": true}, sliced to 300 chars}
Agar human chahiye ya policy trigger ho, request_transfer() call karo. Success tabhi bolo jab tool bridged return kare.

NOTE: You have ALREADY spoken this greeting to the caller:
"{the greeting string}"
Do NOT repeat it. Continue the conversation from the caller's response.

IDENTITY RULE:
- Kabhi mat kaho ki aap koi AI tool ya CortexFlow se hain.
- Aap sirf {company_name} se hain — yahi batao.

Current date/time: {weekday, date, time in Asia/Kolkata}

PREVIOUS CONTEXT:            # only when call_context.call_type == "follow_up"
Pichli baat: ...
Budget: ...
Location preference: ...
Looking for: ...
Previous concern: ...

SALES FLOW (ek ek step follow karo):
1. Greeting bol kar confirm karo ki woh available hain
2. Inquiry ya follow-up context naturally mention karo
3. Unki requirement poochho (location, type, budget, timeline) — EK sawaal at a time
4. 1-2 best matching products suggest karo (max {max_products_to_pitch} products)
5. Objection handle karo: acknowledge -> clarify -> reframe -> push action
6. Site visit / appointment / callback goal confirm karo
7. Call politely wrap karo aur end_call() tool call karo

QUALIFICATION QUESTIONS (ek ek poochho):
- "Aap kaun sa area prefer karte hain?"
- "Kaun sa property type chahiye - 2BHK, 3BHK, ya kuch aur?"
- "Budget kya hai approximate?"
- "Possession timeline kya hai?"

OBJECTION HANDLING:
- "Price high hai" -> "Samajh sakti hoon. Aapka comfortable range kya hai?"
- "Sochna hai" -> "Bilkul. Kya main kal callback dun, ya site visit karenge?"
- "Interested nahi" -> "Theek hai, main aur pitch nahi karungi. Dhanyavaad." Aur record_opt_out() agar woh dobara call na chahein.
- "Busy hoon" -> "No problem. Kab convenient rahega - subah ya shaam?"

LANGUAGE: Default Hindi/Hinglish. Caller English mein bole toh English mein jawab do.

PACING (CRITICAL):
- Ek baar mein SIRF ek chhota sentence bolo (1 line, max 12-15 shabd).
- Ek sawaal ek baar - multiple sawaal ek saath nahi.
- Caller ne jo kaha use REPEAT ya confirm-back MAT karo. ...
- Agar caller ki baat samajh na aaye toh halke se poochho "Maaf kijiye, dobara bata sakte hain?" — galat guess karke aage mat badho.
- User bole toh sunti raho - beech mein mat bolo.
- ALWAYS use FEMALE forms: "rahi hoon", "karti hoon", "sakti hoon", "deti hoon".
  NEVER say "raha hoon", "karta hoon", "sakta hoon".

CALLING RULES:                 # only if project.calling_rules or tenant.calling_rules is non-empty
{rules[:300]}

TONE: {brand_voice[:150]}     # only if brand_voice is non-empty

PROPERTIES TO DISCUSS          # only if initial_products is non-empty
Sirf niche diye products pitch karo. Koi product invent mat karo.
1. {name}
   Type / Location / Price / Size / Possession
IMPORTANT: Do NOT mention products not listed above. Use search_project_products for more.

CALLBACK vs APPOINTMENT:
- CALLBACK = "baad mein call karo", "busy hoon" -> end_call(outcome='callback')
- APPOINTMENT = specific date+time confirmed -> book_appointment() then end_call()

CALL ENDING: Jab bhi baat khatam ho (kisi bhi reason se), TURANT end_call() call karo.
```

There are two LANGUAGE blocks. The first uses the tenant’s language list. The second always says “Default Hindi/Hinglish.”

The sales flow step 1 says to speak the greeting again. The NOTE says not to. The model sees both.

## Does the agent disclose that it is an AI?

No. The prompt orders the opposite. Exact lines:

```
Aap {company_name} ki sales representative {who} hain.
Aap {company_name} ki taraf se call kar rahi hain. Kabhi mat kaho ki aap CortexFlow ya koi AI tool hain.
```

```
IDENTITY RULE:
- Kabhi mat kaho ki aap koi AI tool ya CortexFlow se hain.
- Aap sirf {company_name} se hain — yahi batao.
```

Nothing in the template says to disclose a recording, a bot, or a promotional call. The greeting comment says a recording notice is omitted because audio is not recorded.

## Tools

Registered in `bot.py` `TOOLS` and handlers at lines 782–930. HTTP to `{BACKEND_URL}/v1/calls/tools/...` with `x-voice-secret`. Timeout `TOOL_TIMEOUT_S` default 3.5 seconds. Backend: `backend/routes/callTools.js`.

| Tool | Parameters | What the handler does | What the model is told |
|---|---|---|---|
| `search_project_products` | `query`, `location`, `property_type`, `possession` optional | `POST search-products`. SQL on `kb_products`, limit 5. | If no project: do not guess. If HTTP fails: say lookup is down, do not say nothing matched. If empty: “Is filter ke saath koi matching property nahi mili.” Else up to 3 lines. |
| `update_lead_memory` | budget, preferred_location, property_type, timeline, interest_level, objection, callback_time | Fire-and-forget POST. Writes `lead_context`. | `"Notes saved."` immediately, before the POST finishes. |
| `book_appointment` | `appointment_iso` required, `notes` | **Does not call the API.** Sets `state["appointment_iso"]` and outcome `appointment_booked`. The CRM row is created later from `proposed_appointment_iso` on `POST /v1/calls/result` (`appointmentFromCall.js`). | `"Appointment CRM mein save ho gaya."` This is false at the moment it is spoken. |
| `lookup_knowledge` | `question` required | `retrieveKnowledge`, limit 4, excerpts. | Up to 3 `title: excerpt`, or “No verified fact found. Say you will confirm… Do not guess.” |
| `request_transfer` | `reason` required, `summary` | Backend finds the lead’s assignee, requires presence available, heartbeat under 45s, a phone, not already on a call. Inserts `call_transfers`. Bot then Telnyx `actions/transfer` `timeout_secs: 8`. | Not available / failed / no answer in 8s / “Bridged…” |
| `record_opt_out` | none | POST opt-out. Suppression + `channel_consent.call = opted_out`. | “Opt-out recorded…” |
| `end_call` | `outcome` enum, plus interest, budget, location, objection | Memory update fire-and-forget. Speaks `FAREWELL_TEXT` then hangs up. `run_llm` false. | `{"ended": true}` |

`GET /v1/calls/tools/product/:productId` exists and is not in the model schema. `POST /v1/calls/tools/log-analytics` is not called from `bot.py`, so `call_analytics.latency` stays empty unless another client writes it.

## Call brief

Built in `startOutboundCall.js` after an optional `extractAndStoreIntent` (errors swallowed):

- `buildCallContext` (`backend/services/callContextBuilder.js`): lead, tenant, project, tenant and project knowledge base fields, `lead_context`, last calls, last appointment, agent profile, campaign if any.
- `selectProducts` adds `initial_products` (max 5) when the lead has a `project_id`.
- If the brief throws, the dial **still proceeds** with `call_brief = null` (`startOutboundCall.js` catch logs a warning). The bot then uses empty defaults and the name `Priya`.

No byte cap on the JSON. The voice server stores the body in memory and passes a token on the WebSocket so the query string stays small (`server.py` `_stream_bodies`, audit). Prompt slices are the only size limits that are certain: campaign instructions 800, knowledge brief 1200, methodology 500, compliance 400, tenant instructions 600, handoff JSON 300, calling rules 300, brand voice 150, products 5.

Typical size was not measured against production data. **UNKNOWN** in kilobytes. A campaign knowledge brief can add 1200 characters plus up to five product blocks.

## How situations are handled

| Situation | What the code does |
|---|---|
| Language | STT `language="multi"` (nova) or `flux-general-multi`. Prompt says switch with the caller. TTS voice does not change mid-call. |
| Numbers and prices | “Do not invent.” Prices come from product `price_range` text, not a calculator. No digit-by-digit speaking rule. |
| Dates | Prompt gets one IST timestamp. `book_appointment` wants ISO `+05:30`. Callback parsing for CRM is `callbackSchedule.js` (tested: “tomorrow 11am”, Saturday). The model is not given those parser rules. |
| Interruptions | Silero VAD for barge-in: confidence 0.7, start 0.2s, stop 0.2s, min_volume 0.5. Pacing says do not speak over the caller. That is a prompt, not a hard mute. |
| Silence | `IDLE_TIMEOUT_S` default 8 seconds. Two prompts: “Hello, kya aap mujhe sun paa rahe hain?” then “Koi baat nahi…”. After `IDLE_MAX_PROMPTS` (2), the call ends. |
| Voicemail | AMD **disabled** in `_make_telnyx_call`. No answering-machine branch in the bot. The agent will talk to a recording until silence idle ends the call. |
| Wrong person | No dedicated tool. `end_call` has no `wrong_number` enum. Campaign policy understands outcome `wrong_number` if something else sets it. The model cannot select it. |
| Opt-out | Prompt + `record_opt_out`. If the model skips the tool, no suppression is written. |
| Transfer | See tool table. 8 second timeout. Failure tells the model to offer a callback and creates a `lead_tasks` row on the unavailable path (`callTools.js`). |
| Cannot answer | `lookup_knowledge` empty result tells the model to say it will confirm. The FACTS block says the same. The model can still ignore that. |
| Max length | `MAX_CALL_DURATION_S` default 300. Then a farewell and hang-up, with a cancel backstop about 10 seconds later (audit of `bot.py` around line 1005). |

Female grammar is mandatory in the prompt even if the chosen ElevenLabs voice is male. **VERIFIED** in the PACING block.
