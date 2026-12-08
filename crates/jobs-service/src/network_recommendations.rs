//! Content-based company discovery. Public profile vectors are cached; private
//! project context and feedback are always scoped to the authenticated actor.
use super::*;
use std::{
    collections::HashMap,
    sync::OnceLock,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

type Vector = HashMap<String, f64>;
struct Model {
    signature: String,
    loaded: Instant,
    companies: Vec<Value>,
    idf: Vector,
    vectors: Vec<Vector>,
}
static MODELS: OnceLock<Mutex<HashMap<bool, Arc<Model>>>> = OnceLock::new();

fn tokens(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| {
            s.len() > 2
                && !matches!(
                    *s,
                    "the"
                        | "and"
                        | "for"
                        | "with"
                        | "from"
                        | "our"
                        | "your"
                        | "are"
                        | "that"
                        | "this"
                        | "company"
                        | "companies"
                        | "services"
                        | "solutions"
                        | "solar"
                        | "energy"
                )
        })
        .take(600)
        .map(|s| {
            match s {
                "panels" | "panel" | "modules" => "module",
                "batteries" | "bess" => "battery",
                "installers" | "installer" | "installations" | "installing" | "installs" => {
                    "installation"
                }
                "inverters" => "inverter",
                "manufacturers" | "manufacturing" => "manufacturer",
                "suppliers" | "supplies" | "supplier" | "distribution" | "distributor" => "supply",
                "developers" | "developer" => "development",
                "roofs" | "roofers" | "roof" => "roofing",
                "electricians" | "electrician" => "electrical",
                _ => s,
            }
            .to_owned()
        })
        .collect()
}
fn vector(text: &str, idf: &Vector) -> Vector {
    let mut v = Vector::new();
    for t in tokens(text) {
        if idf.contains_key(&t) {
            *v.entry(t).or_default() += 1.;
        }
    }
    for (t, w) in &mut v {
        *w = (1. + w.ln()) * idf[t];
    }
    let norm = v.values().map(|w| w * w).sum::<f64>().sqrt();
    if norm > 0. {
        for w in v.values_mut() {
            *w /= norm;
        }
    }
    v
}
fn cosine(a: &Vector, b: &Vector) -> f64 {
    a.iter().map(|(t, w)| w * b.get(t).unwrap_or(&0.)).sum()
}
fn strings(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}
fn profile_text(v: &Value) -> String {
    // Weight explicit services more than marketing prose; never use company names.
    let services = strings(v, "services").join(" ");
    format!(
        "{services} {services} {} {} {}",
        v["type"].as_str().unwrap_or(""),
        v["offerings"].as_str().unwrap_or(""),
        v["description"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(1600)
            .collect::<String>()
    )
}
fn role(v: &Value) -> &str {
    v["type"].as_str().unwrap_or("")
}
fn partner_text(role: &str) -> &'static str {
    match role.to_lowercase().as_str() {
        "installer"
        | "contractor"
        | "operations & maintenance"
        | "electrical"
        | "electrician"
        | "roofing"
        | "roofer" => "equipment supply module inverter battery engineering permitting logistics",
        "manufacturer" | "distributor" | "equipment supplier" | "supplier" => {
            "installation construction development electrical procurement"
        }
        "developer" | "epc" => {
            "installation construction engineering electrical commissioning battery procurement"
        }
        _ => "",
    }
}
const STATES: &str = "AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming|DC:District of Columbia";
fn state_names(text: &str) -> Vec<&'static str> {
    let lower = format!(
        " {} ",
        text.to_lowercase()
            .split(|c: char| !c.is_alphabetic())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
    );
    if lower.contains(" canada ") {
        return Vec::new();
    }
    let parts: Vec<_> = text.split(|c: char| !c.is_alphabetic()).collect();
    STATES
        .split('|')
        .filter_map(|pair| {
            let (code, name) = pair.split_once(':').unwrap();
            // State abbreviations must be uppercase tokens, not words like "in" or "or".
            if code == "WA" && (parts.contains(&"DC") || lower.contains(" district of columbia ")) {
                return None;
            }
            if code == "VA" && lower.contains(" west virginia ") && !parts.contains(&"VA") {
                return None;
            }
            (parts.contains(&code) || lower.contains(&format!(" {} ", name.to_lowercase())))
                .then_some(name)
        })
        .collect()
}
fn declared_states(v: &Value) -> Vec<&'static str> {
    let mut states: Vec<_> = strings(v, "service_areas")
        .iter()
        .flat_map(|s| state_names(s))
        .collect();
    if let Some(coverage) = v["coverage"].as_array() {
        for area in coverage.iter().filter(|a| a["country"] == "US") {
            states.extend(state_names(area["state"].as_str().unwrap_or("")));
            for state in strings(area, "states") {
                states.extend(state_names(&state));
            }
        }
    }
    states
}
fn serves(v: &Value, state: &str) -> bool {
    declared_states(v).contains(&state)
        || v["coverage"].as_array().is_some_and(|areas| {
            areas
                .iter()
                .any(|a| a["country"] == "US" && a["kind"] == "country")
        })
        || strings(v, "service_areas").iter().any(|s| {
            matches!(
                s.trim().to_lowercase().as_str(),
                "united states" | "usa" | "us" | "all 50 states" | "united states of america"
            )
        })
}
fn reason(candidate: &Value, states: &[&str], project: f64, history: f64, related: f64) -> String {
    let service = strings(candidate, "services")
        .into_iter()
        .next()
        .unwrap_or_else(|| "Solar industry company".into());
    if let Some(state) = states.iter().find(|s| serves(candidate, s)) {
        let area = strings(candidate, "service_areas")
            .into_iter()
            .find(|area| state_names(area).contains(state))
            .or_else(|| {
                candidate["coverage"].as_array().and_then(|areas| {
                    areas
                        .iter()
                        .find(|a| {
                            a["country"] == "US"
                                && state_names(a["state"].as_str().unwrap_or("")).contains(state)
                        })
                        .and_then(|a| a["label"].as_str())
                        .map(str::to_owned)
                })
            })
            .unwrap_or_else(|| (*state).to_owned());
        return format!("{service} · serves {area}");
    }
    if project >= 0.18 {
        return "Relevant to your open project needs".into();
    }
    if let Some(state) = states
        .iter()
        .find(|s| state_names(candidate["location"].as_str().unwrap_or("")).contains(s))
    {
        return format!("{service} · based in {state}");
    }
    if history >= 0.2 && history > related {
        return "Similar to companies you follow".into();
    }
    if related >= 0.12 {
        return format!("{service} · relevant to your company");
    }
    service
}

fn public_company(mut value: Value) -> Value {
    // Private context is never added to a candidate; internal ranking features
    // are retained only until themed groups have been selected.
    if let Some(o) = value.as_object_mut() {
        for field in ["quality", "offerings", "coverage", "description"] {
            o.remove(field);
        }
    }
    value
}

fn has_service(company: &Value, term: &str) -> bool {
    tokens(&format!(
        "{} {}",
        strings(company, "services").join(" "),
        company["offerings"].as_str().unwrap_or("")
    ))
    .iter()
    .any(|s| s == term)
}
fn supplier(company: &Value) -> bool {
    matches!(
        role(company).to_lowercase().as_str(),
        "manufacturer" | "distributor" | "equipment supplier" | "supplier"
    ) || has_service(company, "supply")
}
fn matches_theme(company: &Value, theme: &str) -> bool {
    match theme {
        "battery" | "module" | "inverter" => supplier(company) && has_service(company, theme),
        "suppliers" => supplier(company),
        "installers" => {
            role(company).eq_ignore_ascii_case("installer") || has_service(company, "installation")
        }
        "engineers" => has_service(company, "engineering") || has_service(company, "design"),
        "developers" => {
            role(company).eq_ignore_ascii_case("developer")
                || role(company).eq_ignore_ascii_case("epc")
        }
        _ => false,
    }
}
fn theme_title(theme: &str) -> &'static str {
    match theme {
        "battery" => "Battery storage suppliers",
        "module" => "Solar panel suppliers",
        "inverter" => "Inverter suppliers",
        "suppliers" => "Solar equipment suppliers",
        "installers" => "Solar installers",
        "engineers" => "Solar design and engineering companies",
        "developers" => "Solar developers and EPCs",
        _ => "Solar industry companies",
    }
}
fn feed_group(
    own: &Value,
    projects: &[String],
    unseen: &[Value],
    sidebar: &HashSet<String>,
) -> (Vec<Value>, Value) {
    let mut themes = if supplier(own) {
        vec!["installers", "developers", "engineers", "suppliers"]
    } else {
        let context = tokens(&format!(
            "{} {}",
            strings(own, "services").join(" "),
            projects.join(" ")
        ));
        let mut themes = Vec::new();
        for term in ["battery", "module", "inverter"] {
            if context.iter().any(|s| s == term) {
                themes.push(term);
            }
        }
        themes.extend(["suppliers", "installers", "engineers", "developers"]);
        themes
    };
    themes.dedup();
    let states = {
        let mut states = state_names(own["location"].as_str().unwrap_or(""));
        for state in declared_states(own) {
            if !states.contains(&state) {
                states.push(state);
            }
        }
        states
    };
    let mut groups: Vec<(String, Vec<Value>)> = Vec::new();
    for theme in themes {
        let group: Vec<_> = unseen
            .iter()
            .filter(|c| matches_theme(c, theme))
            .cloned()
            .collect();
        for state in &states {
            let local: Vec<_> = group.iter().filter(|c| serves(c, state)).cloned().collect();
            groups.push((format!("{} serving {state}", theme_title(theme)), local));
        }
        groups.push((theme_title(theme).into(), group));
    }
    // Prefer a full, coherent carousel. Sparse directories get fewer useful
    // cards rather than unrelated companies under a misleading heading.
    let choice = groups
        .iter()
        .position(|(_, g)| g.len() >= 5)
        .or_else(|| groups.iter().position(|(_, g)| g.len() >= 2));
    let (title, mut group) = if let Some(index) = choice {
        groups.swap_remove(index)
    } else if let Some(service) = strings(own, "services").into_iter().find(|service| {
        unseen
            .iter()
            .any(|c| strings(c, "services").contains(service))
    }) {
        let group = unseen
            .iter()
            .filter(|c| strings(c, "services").contains(&service))
            .cloned()
            .collect();
        (
            format!("Companies offering {}", service.to_lowercase()),
            group,
        )
    } else if let Some((title, group)) = groups.into_iter().find(|(_, g)| !g.is_empty()) {
        (title, group)
    } else {
        return (
            Vec::new(),
            json!({"title":"Explore solar companies", "description":"Find companies by service in the directory."}),
        );
    };
    if group
        .iter()
        .filter(|c| !sidebar.contains(c["id"].as_str().unwrap_or("")))
        .count()
        >= 5
    {
        group.retain(|c| !sidebar.contains(c["id"].as_str().unwrap_or("")));
    }
    group.truncate(8);
    (
        group,
        json!({"title":title,"description":"Follow companies to see their project updates, products and news."}),
    )
}
async fn model(app: &App, demo: bool) -> Result<Arc<Model>> {
    let signature: String = sqlx::query_scalar("SELECT count(*)::text||':'||COALESCE(max(created_at)::text,'') FROM companies WHERE is_demo=$1").bind(demo).fetch_one(&app.db).await?;
    let mut cache = MODELS.get_or_init(Default::default).lock().await;
    if let Some(m) = cache
        .get(&demo)
        .filter(|m| m.signature == signature && m.loaded.elapsed() < Duration::from_secs(120))
    {
        return Ok(m.clone());
    }
    let rows: Vec<String> = sqlx::query_scalar("SELECT jsonb_build_object('id',c.id,'name',c.name,'slug',COALESCE(c.username,c.slug),'logo_url',c.logo_url,'tagline',c.tagline,'description',left(c.description,1600),'type',c.type,'services',c.services,'service_areas',c.service_areas,'location',c.location,'listing_status',c.listing_status,'on_colabb',c.listing_status='managed' AND EXISTS(SELECT 1 FROM memberships m WHERE m.company_id=c.id),'quality',COALESCE(d.score,0),'coverage',COALESCE((SELECT jsonb_agg(jsonb_build_object('label',a.label,'country',a.country_code,'kind',a.kind,'state',a.state_code,'states',a.included_state_codes)) FROM provider_coverage_areas a WHERE a.company_id=c.id AND EXISTS(SELECT 1 FROM provider_current_offerings o WHERE o.company_id=c.id)),'[]'::jsonb),'offerings',COALESCE((SELECT string_agg(o.title||' '||o.category_id,' ') FROM provider_current_offerings o WHERE o.company_id=c.id),''))::text FROM companies c LEFT JOIN provider_directory_completeness d ON d.company_id=c.id WHERE c.is_demo=$1 AND c.profile_archived_at IS NULL ORDER BY c.id").bind(demo).fetch_all(&app.db).await?;
    let companies = json_rows(rows)?;
    let texts: Vec<_> = companies.iter().map(profile_text).collect();
    let mut idf = Vector::new();
    for t in &texts {
        for token in tokens(t).into_iter().collect::<HashSet<_>>() {
            *idf.entry(token).or_default() += 1.;
        }
    }
    for n in idf.values_mut() {
        *n = ((1. + companies.len() as f64) / (1. + *n)).ln() + 1.;
    }
    let vectors = texts.iter().map(|t| vector(t, &idf)).collect();
    let m = Arc::new(Model {
        signature,
        loaded: Instant::now(),
        companies,
        idf,
        vectors,
    });
    cache.insert(demo, m.clone());
    Ok(m)
}

pub(super) async fn suggestions(app: &App, c: &Context, limit: usize) -> Result<Value> {
    let m = model(app, c.is_demo).await?;
    let own = if let Some(id) = c.actor.company.as_deref() {
        parse_json(sqlx::query_scalar("SELECT jsonb_build_object('type',type,'services',services,'service_areas',service_areas,'description',left(description,1600),'location',location)::text FROM companies WHERE id=$1::uuid").bind(id).fetch_one(&app.db).await?)?
    } else {
        json!({})
    };
    let follow_ids: Vec<String> = sqlx::query_scalar("SELECT followed_company_id::text FROM network_follows WHERE user_id=$1::uuid AND company_id=$2::uuid UNION SELECT company_id::text FROM individual_follows WHERE user_id=$1::uuid AND $2::uuid IS NULL").bind(&c.actor.user).bind(c.actor.company.as_deref()).fetch_all(&app.db).await?;
    let excluded: Vec<String> = sqlx::query_scalar("SELECT id::text FROM companies WHERE profile_archived_at IS NOT NULL OR is_demo<>$3 UNION SELECT CASE WHEN blocker_id=$2::uuid THEN blocked_id ELSE blocker_id END::text FROM blocks WHERE blocker_id=$2::uuid OR blocked_id=$2::uuid UNION SELECT unnest(company_ids)::text FROM network_recommendation_events WHERE user_id=$1::uuid AND company_id IS NOT DISTINCT FROM $2::uuid AND kind='dismiss' AND created_at>now()-interval '90 days'")
        .bind(&c.actor.user).bind(c.actor.company.as_deref()).bind(c.is_demo).fetch_all(&app.db).await?;
    let excluded: HashSet<_> = excluded
        .into_iter()
        .chain(follow_ids.clone())
        .chain(c.actor.company.clone())
        .collect();
    let projects: Vec<String> = sqlx::query_scalar("SELECT detail FROM (SELECT title||' '||trade||' '||left(description,1200) AS detail,updated_at FROM jobs WHERE hiring_company_id=$1::uuid AND status='open' UNION ALL SELECT COALESCE(brief->>'title','')||' '||COALESCE(brief->>'projectType','')||' '||COALESCE(brief->>'description','')||' '||COALESCE(brief->>'scope',''),updated_at FROM rfps WHERE company_id=$1::uuid AND status='open') p ORDER BY updated_at DESC LIMIT 10").bind(c.actor.company.as_deref()).fetch_all(&app.db).await?;
    let own_v = vector(&profile_text(&own), &m.idf);
    let partner_v = vector(partner_text(role(&own)), &m.idf);
    let project_v = vector(&projects.join(" "), &m.idf);
    let mut history = Vector::new();
    let mut followed = 0.;
    for (i, co) in m.companies.iter().enumerate() {
        if follow_ids.iter().any(|id| co["id"] == *id) {
            followed += 1.;
            for (t, w) in &m.vectors[i] {
                *history.entry(t.clone()).or_default() += w;
            }
        }
    }
    if followed > 0. {
        for w in history.values_mut() {
            *w /= followed;
        }
    }
    let states = {
        let mut s = declared_states(&own);
        s.extend(state_names(own["location"].as_str().unwrap_or("")));
        s.sort();
        s.dedup();
        s
    };
    let mut ranked: Vec<_> = m
        .companies
        .iter()
        .enumerate()
        .filter(|(_, co)| !excluded.contains(co["id"].as_str().unwrap_or("")))
        .map(|(i, co)| {
            let similar = cosine(&own_v, &m.vectors[i]);
            let partner = cosine(&partner_v, &m.vectors[i]);
            let project = cosine(&project_v, &m.vectors[i]);
            let followed = cosine(&history, &m.vectors[i]);
            let area = if states.iter().any(|s| serves(co, s)) {
                0.22
            } else if states
                .iter()
                .any(|s| state_names(co["location"].as_str().unwrap_or("")).contains(s))
            {
                0.07
            } else {
                0.
            };
            let quality = co["quality"].as_f64().unwrap_or(0.).clamp(0., 100.) / 100.;
            let score = 0.26 * similar
                + 0.28 * partner
                + 0.44 * project
                + 0.18 * followed
                + area
                + 0.08 * quality;
            let mut value = co.clone();
            value["recommendation_reason"] =
                json!(reason(co, &states, project, followed, similar.max(partner)));
            (score, value)
        })
        .collect();
    ranked.sort_by(|a, b| {
        b.0.total_cmp(&a.0)
            .then_with(|| a.1["name"].as_str().cmp(&b.1["name"].as_str()))
            .then_with(|| a.1["id"].as_str().cmp(&b.1["id"].as_str()))
    });
    let recent: Vec<String> = sqlx::query_scalar("SELECT DISTINCT unnest(company_ids)::text FROM network_recommendation_events WHERE user_id=$1::uuid AND company_id IS NOT DISTINCT FROM $2::uuid AND kind IN ('impression','card_view') AND created_at>now()-interval '7 days'")
        .bind(&c.actor.user).bind(c.actor.company.as_deref()).fetch_all(&app.db).await?;

    // Mild diminishing returns per business type keeps a supplier-heavy corpus
    // from crowding out otherwise relevant installers, engineers and developers.
    let mut items = Vec::new();
    let mut roles: HashMap<String, usize> = HashMap::new();
    while !ranked.is_empty() && items.len() < limit.max(80) + recent.len() {
        let best = (0..ranked.len())
            .max_by(|&a, &b| {
                let adjusted = |i: usize| {
                    ranked[i].0 - 0.035 * *roles.get(role(&ranked[i].1)).unwrap_or(&0) as f64
                };
                adjusted(a).total_cmp(&adjusted(b)).then_with(|| b.cmp(&a))
            })
            .unwrap();
        let (_, item) = ranked.remove(best);
        *roles.entry(role(&item).to_owned()).or_default() += 1;
        items.push(item);
    }
    let sidebar_ids: HashSet<_> = items
        .iter()
        .take(3)
        .filter_map(|v| v["id"].as_str().map(str::to_owned))
        .collect();
    let unseen: Vec<_> = items
        .iter()
        .filter(|co| !recent.iter().any(|id| co["id"] == *id))
        .cloned()
        .collect();
    let (feed, heading) = feed_group(&own, &projects, &unseen, &sidebar_ids);
    let policy = policy(app, c, follow_ids.len()).await?;
    Ok(
        json!({"items":items.into_iter().take(limit).map(public_company).collect::<Vec<_>>(),"feed_items":feed.into_iter().map(public_company).collect::<Vec<_>>(),"heading":heading,"policy":policy,"next_cursor":null}),
    )
}

async fn policy(app: &App, c: &Context, following: usize) -> Result<Value> {
    let row=sqlx::query("SELECT count(*) FILTER(WHERE kind='impression' AND created_at>now()-interval '24 hours') AS impressions, count(*) FILTER(WHERE kind='dismiss' AND created_at>now()-interval '7 days') AS dismissals, COALESCE(extract(epoch FROM now()-max(created_at) FILTER(WHERE kind='impression')),999999)::float8 AS exposure_age, COALESCE(extract(epoch FROM now()-max(created_at) FILTER(WHERE kind='follow')),999999)::float8 AS follow_age, COALESCE(extract(epoch FROM now()-max(created_at) FILTER(WHERE kind IN ('dismiss','hide'))),999999)::float8 AS dismiss_age, (extract(doy FROM now())::int) AS day FROM network_recommendation_events WHERE user_id=$1::uuid AND company_id IS NOT DISTINCT FROM $2::uuid")
        .bind(&c.actor.user).bind(c.actor.company.as_deref()).fetch_one(&app.db).await?;
    let impressions: i64 = row.get("impressions");
    let dismissals: i64 = row.get("dismissals");
    let seed = c
        .actor
        .user
        .bytes()
        .chain(c.actor.company.as_deref().unwrap_or("").bytes())
        .fold(row.get::<i32, _>("day") as usize, |a, b| {
            a.wrapping_mul(31).wrapping_add(b as usize)
        });
    let eligible = impressions < 3
        && row.get::<f64, _>("exposure_age") >= 1800.
        && row.get::<f64, _>("follow_age") >= 14400.
        && row.get::<f64, _>("dismiss_age") >= if dismissals >= 2 { 604800. } else { 86400. };
    Ok(
        json!({"eligible":eligible,"after_posts":if following<3 {4+seed%2} else {6+seed%3},"max_per_visit":1,"max_per_day":3}),
    )
}

pub(super) async fn feedback(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let c = context(&app, &headers).await?;
    let id = uid(&v, "id")?.ok_or_else(|| bad("Missing feedback identifier."))?;
    let kind = txt(&v, "kind", 20)?;
    if !matches!(kind, "impression" | "card_view" | "dismiss" | "hide") {
        return Err(bad("Invalid feedback."));
    }
    let ids = fields::id_list(&v, "company_ids", 8)?;
    if matches!(kind, "card_view" | "dismiss") && ids.is_empty() {
        return Err(bad("Choose a company."));
    }
    let mut tx = app.db.begin().await?;
    // Serializes exposure recording across tabs. Duplicate callbacks are harmless.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(format!(
            "recommendations:{}:{:?}",
            c.actor.user, c.actor.company
        ))
        .execute(&mut *tx)
        .await?;
    if kind == "impression" {
        let allowed:bool=sqlx::query_scalar("SELECT count(*) FILTER(WHERE kind='impression' AND created_at>now()-interval '24 hours')<3 AND count(*) FILTER(WHERE kind='impression' AND created_at>now()-interval '30 minutes')=0 AND count(*) FILTER(WHERE kind='follow' AND created_at>now()-interval '4 hours')=0 AND count(*) FILTER(WHERE kind IN ('dismiss','hide') AND created_at>now()-interval '24 hours')=0 AND count(*) FILTER(WHERE kind='dismiss' AND created_at>now()-interval '7 days')<2 FROM network_recommendation_events WHERE user_id=$1::uuid AND company_id IS NOT DISTINCT FROM $2::uuid").bind(&c.actor.user).bind(c.actor.company.as_deref()).fetch_one(&mut *tx).await?;
        if !allowed {
            return Ok(Json(json!({"ok":true,"recorded":false})));
        }
    }
    let valid:i64=sqlx::query_scalar("SELECT count(*) FROM companies WHERE id::text=ANY($1::text[]) AND is_demo=$2 AND profile_archived_at IS NULL").bind(&ids).bind(c.is_demo).fetch_one(&mut *tx).await?;
    if valid != ids.len() as i64 {
        return Err(bad("Company is unavailable."));
    }
    sqlx::query("INSERT INTO network_recommendation_events(user_id,id,company_id,kind,company_ids) VALUES($1::uuid,$2::uuid,$3::uuid,$4,$5::text[]::uuid[]) ON CONFLICT DO NOTHING").bind(&c.actor.user).bind(id).bind(c.actor.company.as_deref()).bind(kind).bind(ids).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true,"recorded":true})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn carousel_groups_are_specific_and_bounded() {
        let own =
            json!({"type":"Installer","services":["Battery storage"],"location":"Cleveland, OH"});
        let companies: Vec<_> = (0..12).map(|i| json!({"id":i.to_string(),"type":"Distributor","services":["Battery storage"],"service_areas":["Ohio"]})).collect();
        let sidebar = HashSet::from(["0".into(), "1".into(), "2".into()]);
        let (cards, heading) = feed_group(&own, &[], &companies, &sidebar);
        assert_eq!(cards.len(), 8);
        assert_eq!(heading["title"], "Battery storage suppliers serving Ohio");
        assert!(cards
            .iter()
            .all(|c| !sidebar.contains(c["id"].as_str().unwrap())));
        let supplier = json!({"type":"Manufacturer","location":"Cleveland, OH"});
        let installers: Vec<_> = (0..6).map(|i| json!({"id":i.to_string(),"type":"Installer","services":["Solar installation"],"location":"Cleveland, OH","service_areas":["Texas"]})).collect();
        let (cards, heading) = feed_group(&supplier, &[], &installers, &HashSet::new());
        assert_eq!(cards.len(), 6);
        assert_eq!(
            heading["title"], "Solar installers",
            "HQ alone does not imply service coverage"
        );
        assert_eq!(
            feed_group(&own, &[], &companies[..3], &sidebar).0.len(),
            3,
            "Sparse groups are not padded"
        );
    }
    #[test]
    fn semantic_terms_align_without_company_names() {
        assert_eq!(
            tokens("panels batteries installers"),
            tokens("module battery installation")
        );
        let docs = [
            "battery storage electrical",
            "roofing installation shingles",
            "battery inverter storage",
        ];
        let idf: Vector = docs
            .iter()
            .flat_map(|s| tokens(s))
            .map(|s| (s, 1.))
            .collect();
        assert!(
            cosine(&vector(docs[0], &idf), &vector(docs[2], &idf))
                > cosine(&vector(docs[0], &idf), &vector(docs[1], &idf))
        );
    }
    #[test]
    fn reasons_do_not_invent_coverage_from_headquarters() {
        let c = json!({"location":"Cleveland, OH","services":["Electrical work"],"service_areas":["Texas"]});
        assert!(!serves(&c, "Ohio"));
        assert!(reason(&c, &["Ohio"], 0., 0., 0.).contains("based in Ohio"));
        assert!(reason(&c, &["Texas"], 0., 0., 0.).contains("serves Texas"));
        assert!(reason(
            &json!({"service_areas":["Cleveland, OH"]}),
            &["Ohio"],
            0.,
            0.,
            0.
        )
        .contains("serves Cleveland, OH"));
        assert!(state_names("Work in solar or storage").is_empty());
        assert_eq!(state_names("Washington, DC"), vec!["District of Columbia"]);
        assert!(state_names("Toronto, Canada").is_empty());
        assert_eq!(state_names("West Virginia"), vec!["West Virginia"]);
        assert!(serves(
            &json!({"coverage":[{"country":"US","state":"OH","kind":"state"}]}),
            "Ohio"
        ));
        assert!(!serves(
            &json!({"coverage":[{"country":"CA","kind":"country"}]}),
            "Ohio"
        ));
    }
}
