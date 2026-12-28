// Shared approval-workflow definitions and SQL builders.
// Mirrored into worker/src/lib/approval.js — keep both copies identical.

export const APPROVAL_MODULES = Object.freeze([
  {
    key: 'articles', label: 'Journal Articles', mode: 'status', table: 'articles',
    pendingValue: 'pending_approval', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: false,
    description: 'Member and staff manuscripts. Originality (Quetext) and bad-word checks always run first.',
  },
  {
    key: 'community_posts', label: 'Community Posts', mode: 'moderation', table: 'community_posts',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Posts shared by members in the community feed.',
  },
  {
    key: 'videos', label: 'Short Videos', mode: 'moderation', table: 'videos',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'YouTube short-video submissions from members.',
  },
  {
    key: 'issues', label: 'Journal Issues', mode: 'status', table: 'issues',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Magazine / e-journal issues.',
  },
  {
    key: 'programs', label: 'Programs', mode: 'status', table: 'programs',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Science programs and statewide activities.',
  },
  {
    key: 'projects', label: 'Student Projects', mode: 'status', table: 'student_projects',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Student science project showcase entries.',
  },
  {
    key: 'press_releases', label: 'Press Releases', mode: 'status', table: 'press_releases',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Manual press releases (external press feeds are not gated).',
  },
  {
    key: 'timeline', label: 'Homepage Timeline', mode: 'status', table: 'history_timeline',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Milestone entries shown on the homepage timeline.',
  },
  {
    key: 'members', label: 'Forum Members', mode: 'status', table: 'forum_members',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'name', defaultAutoApprove: true,
    description: 'Office bearers and forum members listed publicly.',
  },
  {
    key: 'academy_profiles', label: 'Academy Profiles', mode: 'status', table: 'academy_profiles',
    pendingValue: 'pending', approvedValue: 'published', rejectedValue: 'rejected',
    titleColumn: 'name', defaultAutoApprove: true,
    description: 'Academy profile cards.',
  },
  {
    key: 'ticker_headlines', label: 'Ticker Headlines', mode: 'approval', table: 'ticker_headlines',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'text', defaultAutoApprove: true,
    description: 'Custom headline texts in the top ticker.',
  },
  {
    key: 'science_items', label: 'Science News (manual)', mode: 'approval', table: 'science_items',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Admin-entered science news items. Automated live-feed sync is always approved.',
  },
  {
    key: 'opportunities', label: 'Jobs & Exams (manual)', mode: 'approval', table: 'opportunities',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Admin-entered jobs/exams. Live opportunity feeds are not gated.',
  },
  {
    key: 'journal_entries', label: 'Journal Directory (manual)', mode: 'approval', table: 'journal_entries',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'name', defaultAutoApprove: true,
    description: 'Admin-entered journal directory entries. OpenAlex sync is always approved.',
  },
  {
    key: 'live_sessions', label: 'Live Sessions', mode: 'approval', table: 'live_sessions',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Webinars, seminars and online classes.',
  },
  {
    key: 'contests', label: 'Contests', mode: 'approval', table: 'contests',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Science contests and voting rounds.',
  },
  {
    key: 'notifications', label: 'Notifications', mode: 'approval', table: 'notifications',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'title', defaultAutoApprove: true,
    description: 'Role-targeted notices shown in the notification bell.',
  },
  {
    key: 'users', label: 'Member Accounts', mode: 'approval', table: 'users',
    pendingValue: 'pending', approvedValue: 'approved', rejectedValue: 'rejected',
    titleColumn: 'name', defaultAutoApprove: true,
    description: 'New self-registrations. Super Admin invites are created pre-approved.',
  },
]);

const MODULE_MAP = new Map(APPROVAL_MODULES.map((definition) => [definition.key, definition]));

export function approvalModule(moduleKey) {
  return MODULE_MAP.get(String(moduleKey || '')) || null;
}

export function defaultAutoApprove(moduleKey) {
  const definition = MODULE_MAP.get(String(moduleKey || ''));
  return definition ? definition.defaultAutoApprove : true;
}

function reviewColumn(definition) {
  if (definition.mode === 'status') return 'status';
  if (definition.mode === 'moderation') return 'moderation_status';
  return 'approval_status';
}

export function pendingCondition(definition) {
  return `${reviewColumn(definition)} = '${definition.pendingValue}'`;
}

export function pendingCountSelect() {
  return APPROVAL_MODULES
    .map((definition) => `(SELECT COUNT(*)::int FROM ${definition.table} WHERE ${pendingCondition(definition)}) AS "${definition.key}"`)
    .join(', ');
}

export function pendingListSql(definition) {
  const where = pendingCondition(definition);
  const queries = {
    articles: `SELECT id AS "_id", title, LEFT(COALESCE(abstract, ''), 200) AS subtitle,
                      created_at AS "createdAt", status
                 FROM articles WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    community_posts: `SELECT id AS "_id", title, LEFT(COALESCE(body, ''), 200) AS subtitle,
                             created_at AS "createdAt", moderation_status AS status
                        FROM community_posts WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    videos: `SELECT id AS "_id", title, creator_name AS subtitle,
                    created_at AS "createdAt", moderation_status AS status
               FROM videos WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    issues: `SELECT id AS "_id", title, magazine AS subtitle,
                    created_at AS "createdAt", status
               FROM issues WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    programs: `SELECT id AS "_id", title, LEFT(COALESCE(NULLIF(summary, ''), category), 200) AS subtitle,
                      created_at AS "createdAt", status
                 FROM programs WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    projects: `SELECT id AS "_id", title, LEFT(COALESCE(NULLIF(students, ''), school), 200) AS subtitle,
                      created_at AS "createdAt", status
                 FROM student_projects WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    press_releases: `SELECT id AS "_id", title, LEFT(COALESCE(summary, ''), 200) AS subtitle,
                            created_at AS "createdAt", status
                       FROM press_releases WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    timeline: `SELECT id AS "_id", title, LEFT(COALESCE(NULLIF(description, ''), year), 200) AS subtitle,
                      created_at AS "createdAt", status
                 FROM history_timeline WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    members: `SELECT id AS "_id", name AS title, COALESCE(NULLIF(designation, ''), district) AS subtitle,
                     created_at AS "createdAt", status
                FROM forum_members WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    academy_profiles: `SELECT id AS "_id", name AS title, COALESCE(NULLIF(tagline, ''), location) AS subtitle,
                              created_at AS "createdAt", status
                         FROM academy_profiles WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    ticker_headlines: `SELECT id AS "_id", text AS title, category AS subtitle,
                              created_at AS "createdAt", approval_status AS status
                         FROM ticker_headlines WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    science_items: `SELECT id AS "_id", title, COALESCE(NULLIF(publisher, ''), category) AS subtitle,
                           created_at AS "createdAt", approval_status AS status
                      FROM science_items WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    opportunities: `SELECT id AS "_id", title, COALESCE(NULLIF(organization, ''), type) AS subtitle,
                           created_at AS "createdAt", approval_status AS status
                      FROM opportunities WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    journal_entries: `SELECT id AS "_id", name AS title, COALESCE(NULLIF(publisher, ''), discipline) AS subtitle,
                             created_at AS "createdAt", approval_status AS status
                        FROM journal_entries WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    live_sessions: `SELECT id AS "_id", title, speaker AS subtitle,
                           created_at AS "createdAt", approval_status AS status
                      FROM live_sessions WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    contests: `SELECT id AS "_id", title, category AS subtitle,
                      created_at AS "createdAt", approval_status AS status
                 FROM contests WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    notifications: `SELECT id AS "_id", title, LEFT(COALESCE(message, ''), 200) AS subtitle,
                           created_at AS "createdAt", approval_status AS status
                      FROM notifications WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
    users: `SELECT id AS "_id", name AS title, email || ' · ' || role AS subtitle,
                   created_at AS "createdAt", approval_status AS status
              FROM users WHERE ${where} ORDER BY created_at ASC LIMIT 200`,
  };
  return queries[definition.key];
}

// Returns the review state to persist when an item is created.
// - draft/archived/rejected requests are kept as-is
// - explicit pending requests stay pending
// - otherwise the module's auto-approve toggle decides between approved and pending
export function resolveCreateReviewState(definition, requested, autoApprove) {
  const requestedValue = requested === undefined || requested === null || requested === '' ? null : String(requested);
  if (definition.mode === 'approval') {
    if (requestedValue === 'pending' || requestedValue === 'rejected') return requestedValue;
    return autoApprove ? definition.approvedValue : definition.pendingValue;
  }
  if (definition.mode === 'moderation') {
    if (requestedValue === 'pending' || requestedValue === 'approved' || requestedValue === 'rejected') return requestedValue;
    return autoApprove ? definition.approvedValue : definition.pendingValue;
  }
  const keep = new Set(['draft', 'archived', 'rejected']);
  if (requestedValue === 'pending' || requestedValue === definition.pendingValue) return definition.pendingValue;
  if (requestedValue && keep.has(requestedValue)) return requestedValue;
  if (requestedValue === 'approved') return autoApprove ? definition.approvedValue : definition.pendingValue;
  return autoApprove ? definition.approvedValue : definition.pendingValue;
}

export function approveAllSql(definition, actorId) {
  const { table } = definition;
  if (definition.key === 'articles') {
    return {
      text: `UPDATE articles
                SET status = 'published', reviewed_by = $1, reviewed_at = NOW(),
                    published_at = COALESCE(published_at, NOW()), updated_at = NOW()
              WHERE status = 'pending_approval'`,
      values: [actorId],
    };
  }
  if (definition.key === 'press_releases') {
    return {
      text: `UPDATE press_releases
                SET status = 'published', published_at = COALESCE(published_at, NOW()), updated_at = NOW()
              WHERE status = 'pending'`,
      values: [],
    };
  }
  if (definition.mode === 'status') {
    return {
      text: `UPDATE ${table} SET status = 'published', updated_at = NOW() WHERE status = 'pending'`,
      values: [],
    };
  }
  if (definition.mode === 'moderation') {
    return {
      text: `UPDATE ${table} SET moderation_status = 'approved', updated_at = NOW() WHERE moderation_status = 'pending'`,
      values: [],
    };
  }
  return {
    text: `UPDATE ${table} SET approval_status = 'approved', updated_at = NOW() WHERE approval_status = 'pending'`,
    values: [],
  };
}

export function approveOneSql(definition, id, actorId, note) {
  const { table, titleColumn } = definition;
  if (definition.key === 'articles') {
    return {
      text: `UPDATE articles
                SET status = 'published', review_note = $2, reviewed_by = $3, reviewed_at = NOW(),
                    published_at = COALESCE(published_at, NOW()), updated_at = NOW()
              WHERE id = $1
              RETURNING id AS "_id", title`,
      values: [id, note || 'Approved during editorial review', actorId],
    };
  }
  if (definition.key === 'press_releases') {
    return {
      text: `UPDATE press_releases
                SET status = 'published', published_at = COALESCE(published_at, NOW()), updated_at = NOW()
              WHERE id = $1 RETURNING id AS "_id", title`,
      values: [id],
    };
  }
  if (definition.mode === 'status') {
    return {
      text: `UPDATE ${table} SET status = 'published', updated_at = NOW()
              WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
      values: [id],
    };
  }
  if (definition.mode === 'moderation') {
    return {
      text: `UPDATE ${table} SET moderation_status = 'approved', updated_at = NOW()
              WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
      values: [id],
    };
  }
  return {
    text: `UPDATE ${table} SET approval_status = 'approved', updated_at = NOW()
            WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
    values: [id],
  };
}

export function rejectOneSql(definition, id, actorId, note) {
  const { table, titleColumn } = definition;
  if (definition.key === 'articles') {
    return {
      text: `UPDATE articles
                SET status = 'rejected', review_note = $2, reviewed_by = $3, reviewed_at = NOW(),
                    published_at = NULL, updated_at = NOW()
              WHERE id = $1
              RETURNING id AS "_id", title`,
      values: [id, note || 'Rejected during editorial review', actorId],
    };
  }
  if (definition.mode === 'status') {
    return {
      text: `UPDATE ${table} SET status = 'rejected', updated_at = NOW()
              WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
      values: [id],
    };
  }
  if (definition.mode === 'moderation') {
    return {
      text: `UPDATE ${table} SET moderation_status = 'rejected', updated_at = NOW()
              WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
      values: [id],
    };
  }
  return {
    text: `UPDATE ${table} SET approval_status = 'rejected', updated_at = NOW()
            WHERE id = $1 RETURNING id AS "_id", ${titleColumn} AS title`,
    values: [id],
  };
}
