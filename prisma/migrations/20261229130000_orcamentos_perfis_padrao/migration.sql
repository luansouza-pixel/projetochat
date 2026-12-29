-- Perfis padrão criados antes da permissão de orçamentos (Administrador, Supervisor): quem atende conversas também faz orçamento
UPDATE "Perfil" SET "permissoes" = array_append("permissoes", 'orcamentos.ver')
 WHERE "padrao" AND 'atendimento.responder' = ANY ("permissoes") AND NOT ('orcamentos.ver' = ANY ("permissoes"));
