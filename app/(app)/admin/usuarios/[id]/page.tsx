import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  accessGrants,
  clients,
  projectClients,
  projects,
  users,
} from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth/dal";
import { isUuid } from "@/lib/data/access";
import { roleLabel } from "@/lib/labels";
import * as ui from "@/lib/ui/styles";
import { ConfirmButton } from "@/components/confirm-button";
import {
  addGrant,
  removeGrant,
  setUserActive,
  setUserLanguage,
} from "../actions";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { LANGUAGES, languageName } from "@/lib/i18n";
import { ResetPasswordForm, SendLinkForm } from "../forms";

async function UserDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ convite?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { convite } = await searchParams;
  if (!isUuid(id)) notFound();

  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user) notFound();

  const [grants, projectList, clientList] = await Promise.all([
    db
      .select({
        id: accessGrants.id,
        level: accessGrants.level,
        projectId: accessGrants.projectId,
        projectName: projects.name,
        projectClientId: accessGrants.projectClientId,
      })
      .from(accessGrants)
      .leftJoin(projects, eq(projects.id, accessGrants.projectId))
      .where(eq(accessGrants.userId, id)),
    db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .orderBy(asc(projects.name)),
    db
      .select({
        id: projectClients.id,
        projectName: projects.name,
        clientName: clients.name,
      })
      .from(projectClients)
      .innerJoin(projects, eq(projects.id, projectClients.projectId))
      .innerJoin(clients, eq(clients.id, projectClients.clientId))
      .orderBy(asc(projects.name), asc(clients.name)),
  ]);

  const clientLabel = new Map(
    clientList.map((c) => [c.id, `${c.projectName} › ${c.clientName}`]),
  );
  const isClientUser = user.role === "cliente";

  // Some da lista o que a pessoa já tem; volta a aparecer quando o acesso é removido.
  const grantedClients = new Set(
    grants.map((g) => g.projectClientId).filter((v): v is string => !!v),
  );
  const grantedProjects = new Set(
    grants.filter((g) => !g.projectClientId).map((g) => g.projectId),
  );
  const availableProjects = isClientUser
    ? []
    : projectList.filter((p) => !grantedProjects.has(p.id));
  const availableClients = clientList.filter((c) => !grantedClients.has(c.id));
  const nothingLeft =
    availableProjects.length === 0 && availableClients.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/usuarios"
          className="text-sm text-blue-700 hover:underline"
        >
          ← Usuários
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{user.name}</h1>
        <p className="text-sm text-slate-600">
          {user.email} · {roleLabel[user.role]}
          {!user.active && " · desativado"}
          {!user.passwordHash && " · ainda não criou a senha"}
        </p>
        {convite === "enviado" && (
          <p role="status" className="mt-2 text-sm text-green-700">
            Usuário criado e convite enviado para {user.email}.
          </p>
        )}
        {convite === "pendente" && (
          <p role="status" className="mt-2 text-sm text-amber-800">
            Usuário criado, mas o e-mail do convite não saiu. Use “Reenviar
            convite” abaixo para gerar o link e mandar para a pessoa.
          </p>
        )}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Acessos</h2>
        {user.role === "admin" ? (
          <p className="text-sm text-slate-600">
            Administrador acessa todos os projetos sem precisar de vínculo.
          </p>
        ) : (
          <>
            {grants.length > 0 ? (
              <ul className={`${ui.card} divide-y divide-slate-200`}>
                {grants.map((g) => (
                  <li
                    key={g.id}
                    className="flex items-center justify-between gap-2 px-4 py-2 text-sm"
                  >
                    <span>
                      {g.projectClientId
                        ? clientLabel.get(g.projectClientId)
                        : `${g.projectName} (projeto inteiro)`}
                      <span className="ml-2 text-slate-500">
                        {g.level === "editar" ? "Edição" : "Visualização"}
                      </span>
                    </span>
                    <form action={removeGrant}>
                      <input type="hidden" name="userId" value={user.id} />
                      <input type="hidden" name="grantId" value={g.id} />
                      <button className={ui.buttonDanger}>Remover</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">
                Sem acessos. A pessoa entra mas não vê nenhum cliente.
              </p>
            )}

            {nothingLeft ? (
              <p className={`${ui.card} p-4 text-sm text-slate-600`}>
                {clientList.length === 0 && projectList.length === 0
                  ? "Ainda não há projetos nem clientes cadastrados para dar acesso."
                  : "Esta pessoa já tem acesso a tudo o que pode ser liberado. Para trocar um acesso, remova-o acima e ele volta para a lista."}
              </p>
            ) : (
              <form
                action={addGrant}
                className={`${ui.card} flex flex-wrap items-end gap-3 p-4`}
              >
                <input type="hidden" name="userId" value={user.id} />
                <label className={`${ui.label} min-w-60 flex-1`}>
                  Dar acesso a
                  <select name="scope" required className={ui.input}>
                    {availableProjects.length > 0 && (
                      <optgroup label="Projeto inteiro">
                        {availableProjects.map((p) => (
                          <option key={p.id} value={`p:${p.id}`}>
                            {p.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {availableClients.length > 0 && (
                      <optgroup label="Um cliente">
                        {availableClients.map((c) => (
                          <option key={c.id} value={`pc:${c.id}`}>
                            {c.projectName} › {c.clientName}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                {isClientUser ? (
                  <input type="hidden" name="level" value="visualizar" />
                ) : (
                  <label className={ui.label}>
                    Nível
                    <select
                      name="level"
                      defaultValue="editar"
                      className={ui.input}
                    >
                      <option value="editar">Edição</option>
                      <option value="visualizar">Visualização</option>
                    </select>
                  </label>
                )}
                <button className={ui.button}>Dar acesso</button>
              </form>
            )}
            {isClientUser && (
              <p className="text-xs text-slate-500">
                Usuário de cliente só vê o cliente vinculado e nunca edita.
              </p>
            )}
          </>
        )}
      </section>

      <section className={`${ui.card} flex flex-col gap-4 p-4`}>
        <h2 className="font-semibold">Conta</h2>
        <form
          key={user.language}
          action={setUserLanguage}
          className="flex flex-col gap-1"
        >
          <input type="hidden" name="userId" value={user.id} />
          <label className={`${ui.label} max-w-xs`}>
            Idioma das telas e dos e-mails
            <AutoSubmitSelect
              name="language"
              defaultValue={user.language}
              className={ui.input}
            >
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {languageName[l]}
                </option>
              ))}
            </AutoSubmitSelect>
          </label>
          {isClientUser && (
            <p className="text-xs text-slate-500">
              Ao dar acesso a um cliente, a pessoa passa a usar o idioma do
              cadastro desse cliente. A própria pessoa também pode trocar no
              topo da tela.
            </p>
          )}
        </form>
        <SendLinkForm
          userId={user.id}
          hasPassword={Boolean(user.passwordHash)}
        />
        <ResetPasswordForm userId={user.id} />
        {user.id !== admin.id && (
          <form action={setUserActive}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="active" value={String(!user.active)} />
            {user.active ? (
              <ConfirmButton
                className={ui.buttonSecondary}
                message={`Desativar ${user.name}? A pessoa perde o acesso na hora.`}
              >
                Desativar usuário
              </ConfirmButton>
            ) : (
              <button className={ui.buttonSecondary}>Reativar usuário</button>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

export default function UserPage({
  params,
  searchParams,
}: PageProps<"/admin/usuarios/[id]">) {
  return (
    <Suspense fallback={<p className="text-slate-500">Carregando…</p>}>
      <UserDetail
        params={params}
        searchParams={searchParams as Promise<{ convite?: string }>}
      />
    </Suspense>
  );
}
