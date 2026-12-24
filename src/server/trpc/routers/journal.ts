/**
 * 正式分錄 router — Phase 3 tRPC Push + Hash 雜湊鏈寫入
 * 伺服器二次覆核（不信任前端驗證）→ SHA-256 鏈 → 快照級聯 → 審計
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router } from "@/server/trpc/init";
import { authed, admin } from "@/server/trpc/procedures";
import { entrySchema } from "@/server/schemas";
import { postEntry, voidEntry, PostingError } from "@/server/services/posting";
import { nextPeriod } from "@/server/accounting";

const PERIOD_RE = /^\d{4}-\d{2}$/;

// Webhook 通知（非阻塞，失敗唔影響主流程）
// 必須在環境變數設定 NTFY_TOPIC 才會發送（預設關閉）。
// 注意：ntfy.sh 公開 topic 無認證、任何人可訂閱，會洩漏入帳金額，建議自架並使用受限 topic。
function notifyNtfy(message: string) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  try {
    fetch(`https://ntfy.sh/${topic}`, {
      method: "POST",
      body: message,
    }).catch(() => {});
  } catch {
    // 通知失敗絕不影響主流程
  }
}

export const journalRouter = router({
  /** 推送正式分錄（本地驗證通過後呼叫；伺服器仍會二次覆核） */
  post: authed.input(entrySchema).mutation(async ({ ctx, input }) => {
    if (!ctx.session.activeCompanyId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
    }
    try {
      const result = await postEntry({
        companyId: ctx.session.activeCompanyId,
        userId: ctx.session.user.id,
        entryDate: input.entryDate,
        description: input.description,
        lines: input.lines,
        ip: ctx.ip,
      });
      // 通知僅供參考：入帳已成功上鏈，此處任何失敗都不可讓用戶看到錯誤（重試會造成重複分錄）
      try {
        const _comp = await ctx.prisma.company.findUnique({
          where: { id: ctx.session.activeCompanyId! },
          select: { name: true },
        });
        const _amt = input.lines.reduce(
          (s: number, l) => s + Math.max(Number(l.debit || 0), Number(l.credit || 0)),
          0,
        );
        notifyNtfy(`[${_comp?.name ?? "?"}] 入帳 #${result.entryNo} 金額 $${_amt.toFixed(2)}`);
      } catch {
        // 忽略通知失敗
      }
      return result;
    } catch (e) {
      if (e instanceof PostingError) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: e.message,
          cause: e,
        });
      }
      throw e;
    }
  }),

  /** 日記簿（含明細，最新在前；可選日期範圍） */
  list: authed
    .input(z.object({
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(20),
      startPeriod: z.string().regex(PERIOD_RE).optional(),
      endPeriod: z.string().regex(PERIOD_RE).optional(),
    }))
    .query(async ({ ctx, input }) => {
      if (!ctx.session.activeCompanyId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "尚未選擇公司" });
      }
      const where = {
        companyId: ctx.session.activeCompanyId,
        ...(input.startPeriod && input.endPeriod
          ? {
              entryDate: {
                gte: new Date(`${input.startPeriod}-01T00:00:00.000Z`),
                lt: new Date(`${nextPeriod(input.endPeriod)}-01T00:00:00.000Z`),
              },
            }
          : {}),
      };
      const [total, entries] = await ctx.prisma.$transaction([
        ctx.prisma.journalEntry.count({ where }),
        ctx.prisma.journalEntry.findMany({
          where,
          orderBy: { entryNo: "desc" },
          skip: (input.page - 1) * input.pageSize,
          take: input.pageSize,
          include: {
            lines: {
              include: { account: { select: { name: true } } },
              orderBy: { debit: "desc" },
            },
            createdBy: { select: { name: true, email: true } },
          },
        }),
      ]);
      return { total, entries };
    }),

  /** 作廢分錄（僅 ADMIN/OWNER；hash 鏈不變，快照回沖） */
  void: admin
    .input(z.object({ entryId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await voidEntry({
        companyId: ctx.session.activeCompanyId!,
        userId: ctx.session.user.id,
        entryId: input.entryId,
        ip: ctx.ip,
      });
      try {
        const _comp2 = await ctx.prisma.company.findUnique({
          where: { id: ctx.session.activeCompanyId! },
          select: { name: true },
        });
        notifyNtfy(`[${_comp2?.name ?? "?"}] 作廢分錄`);
      } catch {
        // 忽略通知失敗
      }
      return { ok: true };
    }),
});
