"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { useI18n } from "@/components/i18n-provider";
import { ApiError, getMe } from "@/lib/api";

export default function FinanceRedirectPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getMe()
      .then((me) => {
        if (!active) return;
        if (me.role === "OWNER") {
          router.replace("/financeiro/fluxo-caixa");
        } else if (me.role === "ADMIN") {
          router.replace("/financeiro/lancamentos");
        } else {
          router.replace("/dashboard");
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(t("finance.loadError"));
      });
    return () => {
      active = false;
    };
  }, [router, t]);

  return (
    <main className="shell">
      <div className="card">
        <p className="subtitle">{error ?? t("common.loading")}</p>
      </div>
    </main>
  );
}
