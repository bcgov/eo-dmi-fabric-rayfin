/**
 * The people directory (`RegistryUser`): account ID to verified email for each
 * person who has opened the app. Only SQL fragments live here so the registry,
 * administrator and analytics modules can share them without an import cycle.
 */
export const users = '[dbo].[RegistryUsers]';
const exact = (left: string, right: string) => `${left} COLLATE Latin1_General_100_BIN2 = ${right} COLLATE Latin1_General_100_BIN2`;

/** Emails are stored and compared trimmed and lower-cased. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Records the caller's email under their account ID. Idempotent, so a replay
 * after a lost response changes nothing; a token without an email changes
 * nothing, and a stored email is never cleared. Needs `@actor`, `@directoryEmail`,
 * `@directoryId` and `@now`.
 */
export const recordCaller = `
  IF @directoryEmail <> N''
    MERGE ${users} WITH (HOLDLOCK) AS u
    USING (SELECT @actor AS [subject], @directoryEmail AS [email]) AS s
    ON ${exact('u.[subject]', 's.[subject]')}
    WHEN MATCHED AND u.[email] COLLATE Latin1_General_100_BIN2 <> s.[email] COLLATE Latin1_General_100_BIN2 THEN UPDATE SET [email] = s.[email], [updatedAt] = @now
    WHEN NOT MATCHED THEN INSERT ([id],[subject],[email],[updatedAt]) VALUES (@directoryId, s.[subject], s.[email], @now);`;

/**
 * JSON array column `people` of `{ userId, email }` for a project-shaped row:
 * its owner, its managers, and the account in `actorColumn` (last editor or
 * revision actor). People who have never opened the app are omitted.
 */
export function peopleColumn(alias: string, actorColumn: string): string {
  return `JSON_QUERY(ISNULL((SELECT u.[subject] AS [userId], u.[email] FROM ${users} u
    WHERE ${exact('u.[subject]', `${alias}.[owner_id]`)} OR ${exact('u.[subject]', `${alias}.[${actorColumn}]`)}
      OR EXISTS (SELECT 1 FROM OPENJSON(${alias}.[managersJson]) m WHERE ${exact('m.[value]', 'u.[subject]')})
    FOR JSON PATH), '[]')) AS [people]`;
}

/** Email for the account in `column`, or '' when the person has not opened the app. */
export function emailOf(column: string, as: string): string {
  return `ISNULL((SELECT TOP 1 u.[email] FROM ${users} u WHERE ${exact('u.[subject]', column)}), N'') AS [${as}]`;
}

/** Account IDs recorded for `@lookupEmail`, at most two (enough to detect an ambiguous email). */
export const subjectsForEmail = `
  SELECT TOP 2 (SELECT u.[subject] FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS [document]
  FROM ${users} u WHERE u.[email] = @lookupEmail ORDER BY u.[subject];`;
