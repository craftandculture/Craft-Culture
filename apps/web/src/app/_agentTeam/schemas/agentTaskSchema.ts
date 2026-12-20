import { z } from 'zod';

/**
 * A Team Task an agent hands to a person, posted to `/api/v1/agent/tasks`
 *
 * The owner is a first name as the team uses it ("Laraine", "Sophie"); the
 * server matches it to exactly one person on the team or refuses the task.
 */
const agentTaskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  owner: z.string().trim().min(2).max(60),
  what: z.string().trim().min(1).max(400),
  due: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date')
    .nullish(),
  urgent: z.boolean().default(false),
  /** An Index page the job is about */
  link: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/platform\//, 'Links must point to a page in Index')
    .nullish(),
});

export type AgentTaskInput = z.infer<typeof agentTaskSchema>;

export default agentTaskSchema;
