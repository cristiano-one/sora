"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createUser,
  deleteUser,
  getMe,
  getUsers,
  inviteUser,
  updateUser,
  type Me,
  type UserSummary,
} from "@/lib/api";
import { formatPrice } from "@/lib/public";

type Translate = (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string;

function commissionLabel(user: UserSummary, t: Translate): string {
  const parts: string[] = [];
  if (user.commission_percentage) {
    parts.push(`${user.commission_percentage}%`);
  }
  if (parts.length === 0) return "—";
  const base = t(
    `ops.team.base.${user.commission_base}`,
    undefined,
    user.commission_base,
  );
  const employment = t(
    `ops.team.employment.${user.employment_type}`,
    undefined,
    user.employment_type ?? "",
  );
  const products = user.can_earn_product_commission
    ? t("ops.team.yes")
    : t("ops.team.no");
  return t("ops.team.commissionSummary", {
    percentage: parts.join(" + "),
    base,
    employment,
    products,
  });
}

export default function TeamPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sendInvite, setSendInvite] = useState(false);
  const [role, setRole] = useState<"ADMIN" | "COLLABORATOR">("COLLABORATOR");
  const [commissionPercentage, setCommissionPercentage] = useState("40.00");
  const [commissionBase, setCommissionBase] = useState<"GROSS" | "NET">(
    "GROSS",
  );
  const [employmentType, setEmploymentType] = useState<
    "EMPLOYEE" | "PARTNER" | "MEI"
  >("EMPLOYEE");
  const [canManageAiInbox, setCanManageAiInbox] = useState(false);
  const [canEarnProductCommission, setCanEarnProductCommission] =
    useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<UserSummary | null>(null);

  const isOwner = me?.role === "OWNER";
  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const loadUsers = useCallback(async () => {
    const data = await getUsers();
    setUsers(data);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getMe(), getUsers()])
      .then(([user, data]) => {
        if (!active) return;
        setMe(user);
        setUsers(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError ? err.message : t("ops.team.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editing) {
        await updateUser(editing.id, {
          full_name: fullName.trim(),
          role,
          commission_percentage:
            commissionPercentage.trim() === "" ? null : commissionPercentage,
          commission_base: commissionBase,
          employment_type: employmentType,
          can_manage_ai_inbox:
            role === "COLLABORATOR" ? canManageAiInbox : false,
          can_earn_product_commission: canEarnProductCommission,
        });
      } else {
        const payload = {
          full_name: fullName.trim(),
          email: email.trim(),
          role,
          commission_percentage:
            commissionPercentage.trim() === "" ? null : commissionPercentage,
          commission_base: commissionBase,
          employment_type: employmentType,
          can_manage_ai_inbox:
            role === "COLLABORATOR" ? canManageAiInbox : false,
          can_earn_product_commission: canEarnProductCommission,
        };
        if (sendInvite) {
          await inviteUser(payload);
        } else {
          await createUser({ ...payload, password });
        }
      }
      cancelEdit();
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.team.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startEdit(user: UserSummary) {
    setEditing(user);
    setFullName(user.full_name);
    setEmail(user.email);
    setPassword("");
    setRole(user.role === "ADMIN" ? "ADMIN" : "COLLABORATOR");
    setCommissionPercentage(user.commission_percentage ?? "");
    setCommissionBase(user.commission_base === "NET" ? "NET" : "GROSS");
    setEmploymentType(user.employment_type ?? "EMPLOYEE");
    setCanManageAiInbox(user.can_manage_ai_inbox);
    setCanEarnProductCommission(user.can_earn_product_commission);
    setError(null);
  }

  function cancelEdit() {
    setEditing(null);
    setFullName("");
    setEmail("");
    setPassword("");
    setSendInvite(false);
    setRole("COLLABORATOR");
    setCommissionPercentage("40.00");
    setCommissionBase("GROSS");
    setEmploymentType("EMPLOYEE");
    setCanManageAiInbox(false);
    setCanEarnProductCommission(false);
  }

  async function handleDelete(user: UserSummary) {
    if (
      !window.confirm(t("ops.team.deleteConfirm", { name: user.full_name }))
    )
      return;
    setError(null);
    try {
      await deleteUser(user.id);
      if (editing?.id === user.id) cancelEdit();
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.team.deleteError"),
      );
    }
  }

  async function toggleActive(user: UserSummary) {
    setError(null);
    try {
      await updateUser(user.id, { is_active: !user.is_active });
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.team.updateError"),
      );
    }
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ops.team.title")}</h1>
            <p>{t("ops.team.subtitle")}</p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}

        <div className="admin-grid">
          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.team.usersTitle")}</h2>
              <span className="muted-small">
                {t("ops.team.countRegistered", { count: users.length })}
              </span>
            </div>
            {loading ? (
              <p className="table-empty">{t("common.loading")}</p>
            ) : users.length === 0 ? (
              <p className="table-empty">{t("ops.team.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("ops.team.colName")}</th>
                      <th>{t("ops.team.colRole")}</th>
                      <th>{t("ops.team.colCommission")}</th>
                      <th>{t("ops.team.colStatus")}</th>
                      {isManager ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <strong>{user.full_name}</strong>
                          <div className="muted-small">{user.email}</div>
                        </td>
                        <td>
                          <span className="pill pill-manager">
                            {t(`role.${user.role}`, undefined, user.role)}
                          </span>
                          {user.role === "COLLABORATOR" &&
                          user.can_manage_ai_inbox ? (
                            <div style={{ marginTop: 4 }}>
                              <span className="pill pill-active">
                                {t("ops.team.inboxPill")}
                              </span>
                            </div>
                          ) : null}
                        </td>
                        <td className="muted-small">
                          {commissionLabel(user, t)}
                        </td>
                        <td>
                          {user.is_active ? (
                            <span className="pill pill-active">
                              {t("ops.team.active")}
                            </span>
                          ) : (
                            <span className="pill">
                              {t("ops.team.inactive")}
                            </span>
                          )}
                        </td>
                        {isManager && user.role !== "OWNER" ? (
                          <td>
                            <div className="row-actions">
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => startEdit(user)}
                              >
                                {t("ops.team.edit")}
                              </button>
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => toggleActive(user)}
                              >
                                {user.is_active
                                  ? t("ops.team.deactivate")
                                  : t("ops.team.activate")}
                              </button>
                              {(isOwner || user.role === "COLLABORATOR") &&
                              user.id !== me?.id ? (
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  onClick={() => handleDelete(user)}
                                >
                                  {t("ops.team.delete")}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        ) : (
                          <td />
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {isManager ? (
            <section className="panel">
              <div className="panel-title">
                <h2>
                  {editing
                    ? t("ops.team.editTitle")
                    : t("ops.team.newTitle")}
                </h2>
                {editing ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelEdit}
                  >
                    {t("ops.team.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="user-name">
                    {t("ops.team.fullName")}
                  </label>
                  <input
                    id="user-name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    required
                    maxLength={255}
                  />
                </div>
                <div className="field">
                  <label htmlFor="user-email">{t("ops.team.email")}</label>
                  <input
                    id="user-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    disabled={Boolean(editing)}
                    required
                  />
                </div>
                {!editing ? (
                  <>
                    <div className="checkbox-field">
                      <input
                        id="user-invite"
                        type="checkbox"
                        checked={sendInvite}
                        onChange={(event) => {
                          setSendInvite(event.target.checked);
                          setPassword("");
                        }}
                      />
                      <label htmlFor="user-invite">
                        {t("ops.team.inviteLabel")}
                      </label>
                    </div>
                    {!sendInvite ? (
                      <div className="field">
                        <label htmlFor="user-password">
                          {t("ops.team.initialPassword")}
                        </label>
                        <input
                          id="user-password"
                          type="password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          minLength={8}
                          required
                        />
                      </div>
                    ) : (
                      <p className="muted-small">
                        {t("ops.team.inviteNote")}
                      </p>
                    )}
                  </>
                ) : null}
                <div className="field">
                  <label htmlFor="user-role">{t("ops.team.roleLabel")}</label>
                  <select
                    id="user-role"
                    value={role}
                    onChange={(event) => {
                      const nextRole = event.target.value as
                        | "ADMIN"
                        | "COLLABORATOR";
                      setRole(nextRole);
                      if (nextRole !== "COLLABORATOR") {
                        setCanManageAiInbox(false);
                      }
                    }}
                  >
                    {isOwner ? (
                      <option value="ADMIN">{t("role.ADMIN")}</option>
                    ) : null}
                    <option value="COLLABORATOR">
                      {t("role.COLLABORATOR")}
                    </option>
                  </select>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="commission-percentage">
                      {t("ops.team.commissionPercent")}
                    </label>
                    <input
                      id="commission-percentage"
                      value={commissionPercentage}
                      onChange={(event) =>
                        setCommissionPercentage(event.target.value)
                      }
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="commission-base">
                    {t("ops.team.commissionBase")}
                  </label>
                  <select
                    id="commission-base"
                    value={commissionBase}
                    onChange={(event) =>
                      setCommissionBase(event.target.value as "GROSS" | "NET")
                    }
                  >
                    <option value="GROSS">
                      {t("ops.team.commissionBaseGross")}
                    </option>
                    <option value="NET">
                      {t("ops.team.commissionBaseNet")}
                    </option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="employment-type">
                    {t("ops.team.employmentType")}
                  </label>
                  <select
                    id="employment-type"
                    value={employmentType}
                    onChange={(event) =>
                      setEmploymentType(
                        event.target.value as "EMPLOYEE" | "PARTNER" | "MEI",
                      )
                    }
                  >
                    <option value="EMPLOYEE">
                      {t("ops.team.employmentEmployee")}
                    </option>
                    <option value="PARTNER">
                      {t("ops.team.employmentPartner")}
                    </option>
                    <option value="MEI">
                      {t("ops.team.employmentMei")}
                    </option>
                  </select>
                </div>
                {role === "COLLABORATOR" ? (
                  <div className="checkbox-field">
                    <input
                      id="user-ai-inbox"
                      type="checkbox"
                      checked={canManageAiInbox}
                      onChange={(event) =>
                        setCanManageAiInbox(event.target.checked)
                      }
                    />
                    <label htmlFor="user-ai-inbox">
                      {t("ops.team.aiInboxAccess")}
                    </label>
                  </div>
                ) : null}
                <div className="checkbox-field">
                  <input
                    id="user-product-commission"
                    type="checkbox"
                    checked={canEarnProductCommission}
                    onChange={(event) =>
                      setCanEarnProductCommission(event.target.checked)
                    }
                  />
                  <label htmlFor="user-product-commission">
                    {t("ops.team.productCommission")}
                  </label>
                </div>
                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? t("common.saving")
                    : editing
                      ? t("ops.team.saveChanges")
                      : t("ops.team.createUser")}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
