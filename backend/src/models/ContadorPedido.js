import mongoose from "mongoose";

// Um documento por prefixo diário (ex.: "AP-19112026-"). O incremento atômico
// garante números distintos mesmo com vários pedidos criados ao mesmo tempo.
const contadorPedidoSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, min: 0, default: 0 },
  },
  { versionKey: false, timestamps: { createdAt: false, updatedAt: "atualizadoEm" } }
);

export default mongoose.model("ContadorPedido", contadorPedidoSchema, "contadores_pedido");
