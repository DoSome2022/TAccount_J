import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router } from "@/server/trpc/init";
import { admin } from "@/server/trpc/procedures";
import {
  approvePendingEntry,
  listPendingEntries,
  rejectPendingEntry,
} from "@/server/integration/service";
import { IntegrationError } from "@/server/integration/errors";

function mapError(e: unknown): never {
  if (e instanceof IntegrationError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  }
  throw e;
}

/** 待批核整合分錄（ADMIN/OWNER）：Draft → Pending → Approved → Posted */
export const approvalRouter = router({
  list: admin
    .input(z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional() }).optional())
    .query(async ({ ctx, input }) => {
      return listPendingEntries(ctx.session.activeCompanyId, input?.status);
    }),
  approve: admin
    .input(z.object({ pendingId: z.string(), note: z.string().max(200).optional() }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await approvePendingEntry({
          companyId: ctx.session.activeCompanyId,
          pendingId: input.pendingId,
          reviewerId: ctx.session.user.id,
          note: input.note,
          ip: ctx.ip,
        });
      } catch (e) {
        mapError(e);
      }
    }),
  reject: admin
    .input(z.object({ pendingId: z.string(), note: z.string().max(200).optional() }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await rejectPendingEntry({
          companyId: ctx.session.activeCompanyId,
          pendingId: input.pendingId,
          reviewerId: ctx.session.user.id,
          note: input.note,
          ip: ctx.ip,
        });
      } catch (e) {
        mapError(e);
      }
    }),
});
