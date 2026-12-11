import { randomUUID, randomBytes, createHash } from "node:crypto";
export const pilotIds = [
  "10000000-0000-4000-8000-000000000064",
  "20000000-0000-4000-8000-000000000064",
];
export async function spaceFixture(
  db,
  company = pilotIds[0],
  role = "owner",
  name = "Alex Morgan",
) {
  const tag = randomUUID(),
    token = randomBytes(32).toString("hex");
  await db.query(
    "INSERT INTO companies(id,name,slug,listing_status) VALUES($1,$2,$3,'managed') ON CONFLICT(id) DO NOTHING",
    [
      company,
      company === pilotIds[0]
        ? "Sunhub"
        : company === pilotIds[1]
          ? "Colabb"
          : "Outside company",
      "spaces-test-" + company,
    ],
  );
  const user = (
    await db.query(
      "INSERT INTO users(name,email,password_hash,email_verified_at,onboarding_completed_at) VALUES($1,$2,$3,now(),now()) RETURNING id",
      [name, tag + "@spaces.example.test", "unused-isolated-test-password"],
    )
  ).rows[0];
  await db.query(
    "INSERT INTO memberships(company_id,user_id,role) VALUES($1,$2,$3)",
    [company, user.id, role],
  );
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,company_id,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
    [createHash("sha256").update(token).digest("hex"), user.id, company],
  );
  return { id: user.id, company, token, name };
}
export async function removeSpaceFixture(db, ...people) {
  for (const p of people) {
    await db.query("DELETE FROM spaces WHERE created_by=$1", [p.id]);
    await db.query("DELETE FROM users WHERE id=$1", [p.id]);
  }
}
