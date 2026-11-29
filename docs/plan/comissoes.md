# Comissões — regras e precedência

## Ordem aplicada

A regra mais específica vence. Os níveis **não somam** entre si:

1. **Override do profissional + item**: regra em `/comissoes` para aquele
   serviço/produto e aquele profissional.
2. **Padrão do item**: `services.commission_*` ou
   `inventory_items.commission_*`.
3. **Padrão do profissional**: `users.commission_percentage` e
   `users.commission_base`.
4. **Padrão da empresa**: `tenant_settings.default_commission_*`.

A comissão é sempre percentual (`base × percentual`). A base pode ser:

- `GROSS`: valor bruto do item.
- `NET`: valor bruto menos o custo do item.

Se nada estiver definido, a comissão é zero.

### Produtos

Produto só gera comissão quando o profissional tem
`users.can_earn_product_commission = true` no cadastro. Nesse caso, a
comissão do serviço e a comissão do produto **somam** para o profissional.
Se o profissional não estiver habilitado, o item de produto não gera
comissão.

## Onde configurar

- **Serviços** (`/catalogo/servicos`): comissão padrão do serviço.
- **Estoque/insumos** (`/estoque`): comissão padrão do produto.
- **Equipe** (`/equipe`): comissão padrão do profissional e habilitação
  “Recebe comissão sobre produtos vendidos”.
- **Gestão → Regras de comissão** (`/comissoes`): padrão da empresa e
  overrides por profissional + serviço/produto.
- O colaborador vê apenas a própria comissão em `/minha-comissao`.

## Onde é aplicado

- **Atendimentos concluídos**: a comissão é calculada na conclusão e
  congelada em `appointments.commission_amount` +
  `appointments.commission_rule_id`.
- **Itens de comanda pagos**: a comissão é calculada no fechamento e
  congelada em `sale_items.commission_amount` +
  `sale_items.commission_rule_id`.
- **Relatórios** (`/financeiro/comissoes`, DRE e estimativa da SORA IA)
  usam o valor congelado quando existe; registros antigos são calculados
  pela regra vigente como fallback.
- **SORA IA**: `consultar_minha_comissao` responde “minha comissão”,
  “quanto tenho a receber” e períodos como “este mês”, “mês passado”,
  “semana passada” e intervalos explícitos. `ranking_comissoes` continua
  respondendo o ranking da equipe.

## Regra anti-duplicidade

Quando uma comanda nasce de um agendamento, o item de serviço principal
não entra novamente no relatório de comissão: o atendimento já representa
esse serviço. Produtos, pacotes e serviços extras adicionados à mesma
comanda continuam sendo comissionados.

## Segurança

- `commission_rules` tem RLS por tenant e `FORCE ROW LEVEL SECURITY`.
- Leitura/escrita de regras é restrita a `OWNER`/`ADMIN`.
- Acesso cross-tenant responde `404`.
- Alterações geram `AuditLog`.
