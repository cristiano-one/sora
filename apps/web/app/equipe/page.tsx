"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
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

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Dono / Gestor",
  ADMIN: "Administrador",
  COLLABORATOR: "Colaborador",
};

const EMPLOYMENT_LABEL: Record<string, string> = {
  EMPLOYEE: "CLT/Funcionário",
  PARTNER: "Parceiro",
  MEI: "MEI",
};

function commissionLabel(user: UserSummary): string {
  const parts: string[] = [];
  if (user.commission_percentage) {
    parts.push(`${user.commission_percentage}%`);
  }
  if (parts.length === 0) return "—";
  return `${parts.join(" + ")} · ${user.commission_base} · ${
    EMPLOYMENT_LABEL[user.employment_type] ?? user.employment_type
  } · produtos: ${user.can_earn_product_commission ? "sim" : "não"}`;
}

export default function TeamPage() {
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
            err instanceof ApiError ? err.message : "Falha ao carregar equipe.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
        err instanceof ApiError ? err.message : "Falha ao salvar usuário.",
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
    if (!window.confirm(`Excluir o usuário ${user.full_name}?`)) return;
    setError(null);
    try {
      await deleteUser(user.id);
      if (editing?.id === user.id) cancelEdit();
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Falha ao excluir usuário.",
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
        err instanceof ApiError ? err.message : "Falha ao atualizar usuário.",
      );
    }
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>Equipe</h1>
            <p>
              Colaboradores, administradores e regras de comissão. O dono não
              pode ser rebaixado.
            </p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}

        <div className="admin-grid">
          <section className="panel">
            <div className="panel-title">
              <h2>Usuários</h2>
              <span className="muted-small">{users.length} cadastrados</span>
            </div>
            {loading ? (
              <p className="table-empty">Carregando…</p>
            ) : users.length === 0 ? (
              <p className="table-empty">Nenhum usuário encontrado.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th>Papel</th>
                      <th>Comissão</th>
                      <th>Status</th>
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
                            {ROLE_LABEL[user.role] ?? user.role}
                          </span>
                          {user.role === "COLLABORATOR" &&
                          user.can_manage_ai_inbox ? (
                            <div style={{ marginTop: 4 }}>
                              <span className="pill pill-active">
                                Atendimento
                              </span>
                            </div>
                          ) : null}
                        </td>
                        <td className="muted-small">
                          {commissionLabel(user)}
                        </td>
                        <td>
                          {user.is_active ? (
                            <span className="pill pill-active">Ativo</span>
                          ) : (
                            <span className="pill">Inativo</span>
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
                                Editar
                              </button>
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => toggleActive(user)}
                              >
                                {user.is_active ? "Desativar" : "Ativar"}
                              </button>
                              {(isOwner || user.role === "COLLABORATOR") &&
                              user.id !== me?.id ? (
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  onClick={() => handleDelete(user)}
                                >
                                  Excluir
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
                <h2>{editing ? "Editar usuário" : "Novo usuário"}</h2>
                {editing ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelEdit}
                  >
                    Cancelar edição
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="user-name">Nome completo</label>
                  <input
                    id="user-name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    required
                    maxLength={255}
                  />
                </div>
                <div className="field">
                  <label htmlFor="user-email">E-mail</label>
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
                        Enviar convite por e-mail (usuário define a senha)
                      </label>
                    </div>
                    {!sendInvite ? (
                      <div className="field">
                        <label htmlFor="user-password">Senha inicial</label>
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
                        O convite será registrado no log da API em modo mock e
                        expira em 7 dias.
                      </p>
                    )}
                  </>
                ) : null}
                <div className="field">
                  <label htmlFor="user-role">Papel</label>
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
                    {isOwner ? <option value="ADMIN">Administrador</option> : null}
                    <option value="COLLABORATOR">Colaborador</option>
                  </select>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="commission-percentage">Comissão %</label>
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
                  <label htmlFor="commission-base">Base da comissão</label>
                  <select
                    id="commission-base"
                    value={commissionBase}
                    onChange={(event) =>
                      setCommissionBase(event.target.value as "GROSS" | "NET")
                    }
                  >
                    <option value="GROSS">Bruto</option>
                    <option value="NET">Líquido</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="employment-type">Vínculo</label>
                  <select
                    id="employment-type"
                    value={employmentType}
                    onChange={(event) =>
                      setEmploymentType(
                        event.target.value as "EMPLOYEE" | "PARTNER" | "MEI",
                      )
                    }
                  >
                    <option value="EMPLOYEE">CLT/Funcionário</option>
                    <option value="PARTNER">Parceiro (salão-parceiro)</option>
                    <option value="MEI">MEI</option>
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
                      Acesso ao atendimento WhatsApp (inbox)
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
                    Recebe comissão sobre produtos vendidos
                  </label>
                </div>
                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? "Salvando…"
                    : editing
                      ? "Salvar alterações"
                      : "Cadastrar usuário"}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
