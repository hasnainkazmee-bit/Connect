-- $1: active company, $2: demo realm, $3: viewer. No message or proposal text.
-- An unanswered invitation or one-sided message is not a successful interaction.
WITH quote_candidates AS (
  (SELECT q.id,q.job_id,q.provider_company_id,q.status,q.created_at,q.updated_at,
     j.hiring_company_id,j.chosen_quote_id,j.status AS job_status
   FROM jobs j JOIN job_quotes q ON q.job_id=j.id
   WHERE j.hiring_company_id=$1::uuid AND q.updated_at>now()-interval '180 days'
   ORDER BY q.updated_at DESC,q.id LIMIT 240)
  UNION
  (SELECT q.id,q.job_id,q.provider_company_id,q.status,q.created_at,q.updated_at,
     j.hiring_company_id,j.chosen_quote_id,j.status AS job_status
   FROM job_quotes q JOIN jobs j ON j.id=q.job_id
   WHERE q.provider_company_id=$1::uuid AND q.updated_at>now()-interval '180 days'
   ORDER BY q.updated_at DESC,q.id LIMIT 240)
), proposal_candidates AS (
  (SELECT p.id,p.company_id,p.rfp_id,p.submitted_at,r.company_id AS owner_id,r.selected_proposal_id
   FROM rfps r JOIN rfp_proposals p ON p.rfp_id=r.id
   WHERE r.company_id=$1::uuid AND r.status<>'draft' AND r.is_demo=$2
     AND p.submitted_at>now()-interval '180 days' AND p.submitted IS NOT NULL
   ORDER BY p.submitted_at DESC,p.id LIMIT 240)
  UNION
  (SELECT p.id,p.company_id,p.rfp_id,p.submitted_at,r.company_id AS owner_id,r.selected_proposal_id
   FROM rfp_proposals p JOIN rfps r ON r.id=p.rfp_id
   WHERE p.company_id=$1::uuid AND r.status<>'draft' AND r.is_demo=$2
     AND p.submitted_at>now()-interval '180 days' AND p.submitted IS NOT NULL
   ORDER BY p.submitted_at DESC,p.id LIMIT 240)
), company_threads AS (
  SELECT c.id,CASE WHEN c.company_a=$1::uuid THEN c.company_b ELSE c.company_a END AS partner
  FROM connections c WHERE (c.company_a=$1::uuid OR c.company_b=$1::uuid) AND c.status='connected'
), recent_job_threads AS (
  SELECT DISTINCT job_id,provider_company_id FROM (
    SELECT job_id,provider_company_id FROM job_messages
    WHERE sender_company_id=$1::uuid AND created_at>now()-interval '180 days'
    ORDER BY created_at DESC,id LIMIT 480
  ) recent
), signals AS (
  SELECT CASE WHEN q.hiring_company_id=$1::uuid THEN q.provider_company_id ELSE q.hiring_company_id END AS partner,
    CASE WHEN q.id=q.chosen_quote_id AND q.status='chosen' THEN 4.0 ELSE 2.0 END AS strength,
    q.updated_at AS occurred_at
  FROM quote_candidates q
  WHERE q.job_status NOT IN ('draft','cancelled')
    AND q.status IN ('submitted','changes_requested','chosen','not_chosen')
    AND ((q.id=q.chosen_quote_id AND q.status='chosen') OR EXISTS(
      SELECT 1 FROM job_invitations i WHERE i.job_id=q.job_id AND i.provider_company_id=q.provider_company_id
        AND i.status='pending' AND i.created_at<=q.created_at))
  UNION ALL
  SELECT CASE WHEN p.owner_id=$1::uuid THEN p.company_id ELSE p.owner_id END,
    CASE WHEN p.id=p.selected_proposal_id THEN 4.0 ELSE 2.0 END,p.submitted_at
  FROM proposal_candidates p WHERE p.id=p.selected_proposal_id OR EXISTS(
    SELECT 1 FROM rfp_invitations i WHERE i.rfp_id=p.rfp_id AND i.company_id=p.company_id
      AND i.created_at<=p.submitted_at)
  UNION ALL
  SELECT c.partner,3.0,LEAST(outgoing.created_at,incoming.created_at)
  FROM company_threads c
  JOIN LATERAL (SELECT created_at FROM messages WHERE connection_id=c.id AND sender_company_id=$1::uuid
    AND created_at>now()-interval '180 days' ORDER BY created_at DESC LIMIT 1) outgoing ON true
  JOIN LATERAL (SELECT created_at FROM messages WHERE connection_id=c.id AND sender_company_id=c.partner
    AND created_at>now()-interval '180 days' ORDER BY created_at DESC LIMIT 1) incoming ON true
  UNION ALL
  SELECT CASE WHEN j.hiring_company_id=$1::uuid THEN t.provider_company_id ELSE j.hiring_company_id END,
    3.0,LEAST(outgoing.created_at,incoming.created_at)
  FROM recent_job_threads t JOIN jobs j ON j.id=t.job_id
  JOIN LATERAL (SELECT created_at FROM job_messages m WHERE m.job_id=t.job_id
    AND m.provider_company_id=t.provider_company_id AND m.sender_company_id=$1::uuid
    AND m.created_at>now()-interval '180 days' ORDER BY m.created_at DESC LIMIT 1) outgoing ON true
  JOIN LATERAL (SELECT created_at FROM job_messages m WHERE m.job_id=t.job_id
    AND m.provider_company_id=t.provider_company_id AND m.sender_company_id=
      CASE WHEN j.hiring_company_id=$1::uuid THEN t.provider_company_id ELSE j.hiring_company_id END
    AND m.created_at>now()-interval '180 days' ORDER BY m.created_at DESC LIMIT 1) incoming ON true
  WHERE (j.hiring_company_id=$1::uuid OR t.provider_company_id=$1::uuid)
    AND j.status NOT IN ('draft','cancelled')
)
SELECT s.partner::text AS company_id,
  max(s.strength*power(0.5,GREATEST(0,extract(epoch FROM now()-s.occurred_at))/7776000))::float8 AS weight
FROM signals s JOIN companies c ON c.id=s.partner
WHERE c.id<>$1::uuid AND c.is_demo=$2 AND c.profile_archived_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM blocks b WHERE
    (b.blocker_id=$1::uuid AND b.blocked_id=c.id) OR (b.blocker_id=c.id AND b.blocked_id=$1::uuid))
  AND NOT EXISTS(SELECT 1 FROM network_recommendation_events e
    WHERE e.user_id=$3::uuid AND e.company_id=$1::uuid AND e.kind='dismiss'
      AND e.created_at>now()-interval '90 days' AND c.id=ANY(e.company_ids))
GROUP BY s.partner ORDER BY weight DESC,s.partner LIMIT 120;
