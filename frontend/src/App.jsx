import { useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import ContaDashboard from "./pages/ContaDashboard/ContaDashboard";
import AdminUsuarios from "./pages/AdminUsuarios/AdminUsuarios";
import Carteira from "./pages/Carteira/Carteira";
import Login from "./pages/Login/Login";
import Catalogo from "./pages/Catalogo/Catalogo";
import MeusPedidos from "./pages/MeusPedidos/MeusPedidos";
import AdminClientes from "./pages/AdminClientes/AdminClientes";
import Cadastro from "./pages/Cadastro/Cadastro";
import CadastroGroomer from "./pages/CadastroGroomer/CadastroGroomer";
import GroomerHome from "./pages/GroomerHome/GroomerHome";
import AdminProdutos from "./pages/AdminProdutos/AdminProdutos";
import AdminPrecos from "./pages/AdminPrecos/AdminPrecos";
import AdminTabelas from "./pages/AdminTabelas/AdminTabelas";
import AdminPedidos from "./pages/AdminPedidos/AdminPedidos";
import Dashboard from "./pages/Dashboard/Dashboard";
import PrecosClienteFinal from "./pages/PrecosClienteFinal/PrecosClienteFinal";
import MateriaisMarketing from "./pages/MateriaisMarketing/MateriaisMarketing";
import AdminMateriaisMarketing from "./pages/AdminMateriaisMarketing/AdminMateriaisMarketing";
import Treinamentos from "./pages/Treinamentos/Treinamentos";
import TreinamentoDetalhe from "./pages/TreinamentoDetalhe/TreinamentoDetalhe";
import AdminTreinamentos from "./pages/AdminTreinamentos/AdminTreinamentos";
import AdminBanners from "./pages/AdminBanners/AdminBanners";
import MarketingDashboard from "./pages/MarketingDashboard/MarketingDashboard";
import LogisticaDashboard from "./pages/LogisticaDashboard/LogisticaDashboard";
import LogisticaPedidos from "./pages/LogisticaPedidos/LogisticaPedidos";
import AdminOperadoresLogistica from "./pages/AdminOperadoresLogistica/AdminOperadoresLogistica";
import AdminMetricasPedidos from "./pages/AdminMetricasPedidos/AdminMetricasPedidos";
import NecessidadeProducao from "./pages/NecessidadeProducao/NecessidadeProducao";
import NovoPedidoComercial from "./pages/NovoPedidoComercial/NovoPedidoComercial";
import NatalParticipar from "./pages/NatalParticipar/NatalParticipar";
import NatalDistribuidor from "./pages/NatalDistribuidor/NatalDistribuidor";
import NatalGestao from "./pages/NatalGestao/NatalGestao";
import {
  HomeRedirect,
  NotFoundRoute,
  RoleRoute,
} from "./components/RouteGuards/RouteGuards";
import { registrarBloqueioRodaInputsNumericos } from "./utils/numberInputWheel";
import EsqueciSenha from "./pages/RecuperacaoSenha/EsqueciSenha";
import RedefinirSenha from "./pages/RecuperacaoSenha/RedefinirSenha";
import ConfirmarEmail from "./pages/RecuperacaoSenha/ConfirmarEmail";
import DocumentoLegalPage from "./pages/Legal/DocumentoLegalPage";
import PrivacidadePublica from "./pages/Legal/PrivacidadePublica";
import ConfirmarSolicitacao from "./pages/Legal/ConfirmarSolicitacao";
import AtualizacaoTermos from "./pages/AtualizacaoTermos/AtualizacaoTermos";
import MinhaConta from "./pages/MinhaConta/MinhaConta";
import AdminPrivacidade from "./pages/AdminPrivacidade/AdminPrivacidade";
import PrivacyNotice from "./components/PrivacyNotice/PrivacyNotice";

function App() {
  useEffect(() => registrarBloqueioRodaInputsNumericos(), []);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/conta" element={<RoleRoute role="cliente"><ContaDashboard /></RoleRoute>} />
        <Route path="/vendas" element={<RoleRoute roles={["vendedor", "comercial", "admin"]}><ContaDashboard sales /></RoleRoute>} />
        <Route path="/carteira" element={<RoleRoute roles={["vendedor", "comercial", "admin"]}><Carteira /></RoleRoute>} />
        <Route path="/usuarios" element={<RoleRoute role="admin"><AdminUsuarios /></RoleRoute>} />
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<Login />} />
        <Route path="/admin/login" element={<Login />} />
        <Route path="/cadastro" element={<Cadastro />} />
        <Route path="/cadastro-groomer" element={<CadastroGroomer />} />
        <Route
          path="/groomer"
          element={(
            <RoleRoute role="groomer">
              <GroomerHome />
            </RoleRoute>
          )}
        />
        <Route
          path="/catalogo"
          element={(
            <RoleRoute role="cliente">
              <Catalogo />
            </RoleRoute>
          )}
        />
        <Route
          path="/meus-pedidos"
          element={(
            <RoleRoute role="cliente">
              <MeusPedidos />
            </RoleRoute>
          )}
        />
        <Route
          path="/precos-cliente-final"
          element={(
            <RoleRoute role="cliente">
              <PrecosClienteFinal />
            </RoleRoute>
          )}
        />
        <Route
          path="/materiais-marketing"
          element={(
            <RoleRoute roles={["cliente", "groomer"]}>
              <MateriaisMarketing />
            </RoleRoute>
          )}
        />
        <Route
          path="/treinamentos"
          element={(
            <RoleRoute roles={["cliente", "groomer"]}>
              <Treinamentos />
            </RoleRoute>
          )}
        />
        <Route
          path="/treinamentos/:id"
          element={(
            <RoleRoute roles={["cliente", "groomer"]}>
              <TreinamentoDetalhe />
            </RoleRoute>
          )}
        />
        <Route
          path="/clientes"
          element={(
            <RoleRoute role="admin">
              <AdminClientes />
            </RoleRoute>
          )}
        />
        <Route
          path="/produtos"
          element={(
            <RoleRoute role="admin">
              <AdminProdutos />
            </RoleRoute>
          )}
        />
        <Route
          path="/precos"
          element={(
            <RoleRoute roles={["admin", "comercial"]}>
              <AdminPrecos />
            </RoleRoute>
          )}
        />
        <Route
          path="/tabelas"
          element={(
            <RoleRoute roles={["admin", "comercial"]}>
              <AdminTabelas />
            </RoleRoute>
          )}
        />
        <Route
          path="/pedidos"
          element={(
            <RoleRoute roles={["admin", "comercial"]}>
              <AdminPedidos />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/operadores-logistica"
          element={(
            <RoleRoute role="admin">
              <AdminOperadoresLogistica />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/metricas-operacionais"
          element={(
            <RoleRoute role="admin">
              <AdminMetricasPedidos />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin"
          element={(
            <RoleRoute role="admin">
              <Dashboard />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/materiais-marketing"
          element={(
            <RoleRoute role="admin">
              <AdminMateriaisMarketing />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/banners"
          element={(
            <RoleRoute role="admin">
              <AdminBanners />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/treinamentos"
          element={(
            <RoleRoute role="admin">
              <AdminTreinamentos />
            </RoleRoute>
          )}
        />
        <Route
          path="/marketing"
          element={(
            <RoleRoute role="marketing">
              <MarketingDashboard />
            </RoleRoute>
          )}
        />
        <Route
          path="/marketing/conteudos"
          element={(
            <RoleRoute role="marketing">
              <AdminMateriaisMarketing
                apiBase="/marketing/conteudos"
                pageTitle="Conteúdos"
              />
            </RoleRoute>
          )}
        />
        <Route
          path="/marketing/banners"
          element={(
            <RoleRoute role="marketing">
              <AdminBanners />
            </RoleRoute>
          )}
        />
        <Route
          path="/marketing/treinamentos"
          element={(
            <RoleRoute role="marketing">
              <AdminTreinamentos
                apiBase="/marketing/treinamentos"
                pageTitle="Treinamentos"
              />
            </RoleRoute>
          )}
        />
        <Route
          path="/logistica"
          element={(
            <RoleRoute role="logistica">
              <LogisticaDashboard />
            </RoleRoute>
          )}
        />
        <Route
          path="/logistica/pedidos"
          element={(
            <RoleRoute role="logistica">
              <LogisticaPedidos />
            </RoleRoute>
          )}
        />
        <Route
          path="/necessidade-producao"
          element={(
            <RoleRoute roles={["admin", "logistica"]}>
              <NecessidadeProducao />
            </RoleRoute>
          )}
        />
        <Route
          path="/pedidos/novo"
          element={(
            <RoleRoute role="comercial">
              <NovoPedidoComercial />
            </RoleRoute>
          )}
        />
        {/* Segurança da conta, privacidade e documentos legais. */}
        <Route path="/esqueci-senha" element={<EsqueciSenha />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        <Route path="/confirmar-email" element={<ConfirmarEmail />} />
        <Route path="/termos-de-uso" element={<DocumentoLegalPage tipo="termos_uso" caminho="/termos-de-uso" />} />
        <Route path="/termos-de-uso/versoes/:versao" element={<DocumentoLegalPage tipo="termos_uso" caminho="/termos-de-uso" />} />
        <Route path="/politica-de-privacidade" element={<DocumentoLegalPage tipo="politica_privacidade" caminho="/politica-de-privacidade" />} />
        <Route path="/politica-de-privacidade/versoes/:versao" element={<DocumentoLegalPage tipo="politica_privacidade" caminho="/politica-de-privacidade" />} />
        <Route path="/politica-de-cookies" element={<DocumentoLegalPage tipo="politica_cookies" caminho="/politica-de-cookies" />} />
        <Route path="/politica-de-cookies/versoes/:versao" element={<DocumentoLegalPage tipo="politica_cookies" caminho="/politica-de-cookies" />} />
        <Route path="/natal-2026/aviso-de-privacidade" element={<DocumentoLegalPage tipo="aviso_privacidade_natal_2026" caminho="/natal-2026/aviso-de-privacidade" />} />
        <Route path="/privacidade" element={<PrivacidadePublica />} />
        <Route path="/privacidade/confirmar-solicitacao" element={<ConfirmarSolicitacao />} />
        <Route path="/atualizacao-termos" element={<AtualizacaoTermos />} />
        <Route
          path="/minha-conta"
          element={(
            <RoleRoute roles={["admin", "comercial", "vendedor", "marketing", "logistica", "cliente", "groomer"]}>
              <MinhaConta />
            </RoleRoute>
          )}
        />
        <Route
          path="/admin/privacidade"
          element={(
            <RoleRoute roles={["admin", "comercial", "vendedor", "marketing", "logistica"]}>
              <AdminPrivacidade />
            </RoleRoute>
          )}
        />
        {/* Natal Premiado 2026: formulário público (sem login) e painéis internos. */}
        <Route path="/natal-2026/participar/:codigo" element={<NatalParticipar />} />
        <Route
          path="/natal-2026"
          element={(
            <RoleRoute role="cliente">
              <NatalDistribuidor />
            </RoleRoute>
          )}
        />
        <Route
          path="/natal-2026/gestao"
          element={(
            <RoleRoute roles={["admin", "comercial"]}>
              <NatalGestao />
            </RoleRoute>
          )}
        />
        <Route path="*" element={<NotFoundRoute />} />
      </Routes>
      <PrivacyNotice />
    </BrowserRouter>
  );
}

export default App;
