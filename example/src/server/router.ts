import { initTRPC } from "@trpc/server";
import { z } from "zod";

const t = initTRPC.create();

const userRouter = t.router({
  getById: t.procedure
    .input(z.object({ id: z.string() }))
    .output(
      z.object({
        id: z.string(),
        name: z.string(),
        email: z.string().optional(),
      })
    )
    .query(({ input }) => {
      return { id: input.id, name: "Alice", email: "alice@example.com" };
    }),

  create: t.procedure
    .input(
      z.object({
        name: z.string(),
        email: z.string().email(),
      })
    )
    .output(
      z.object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
      })
    )
    .mutation(({ input }) => {
      return { id: "new-id", ...input };
    }),
});

const postRouter = t.router({
  list: t.procedure
    .input(
      z.object({
        limit: z.number().int().optional(),
        cursor: z.string().optional(),
      })
    )
    .output(
      z.object({
        items: z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            content: z.string(),
            authorId: z.string(),
          })
        ),
        nextCursor: z.string().optional(),
      })
    )
    .query(({ input }) => {
      return { items: [], nextCursor: undefined };
    }),
});

export const appRouter = t.router({
  user: userRouter,
  post: postRouter,
});

export type AppRouter = typeof appRouter;
