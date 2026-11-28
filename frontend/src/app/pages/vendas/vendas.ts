import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, Inject, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIcon } from '@angular/material/icon';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatTableModule } from '@angular/material/table';
import { MatInputModule } from '@angular/material/input';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Produto } from '../../models/produto';
import { Cliente } from '../../models/cliente';
import { ProdutoService } from '../../services/produto.service';
import { VendaService } from '../../services/venda.service';
import { ClienteService } from '../../services/cliente.service';
import { AuthService } from '../../services/auth.service';
import { formatarTelefone, normalizarTexto, agruparPorCategoria, GrupoCategoria, secoesDoFiltro, buscarNasSecoes } from '../../utils/utils';
import { Footer } from '../../footer/footer';
import { ValorMonetarioDirective } from '../../shared/valor-monetario/valor-monetario.directive';
import { ehAtalhoAlt } from '../../shared/atalho-teclado';
import { ConfirmDialog } from '../clientes/clientes';

/** Foca e abre a lista de um mat-select (atalhos de teclado) */
function abrirLista(select: MatSelect | undefined) {
  if (!select || select.disabled) return;
  select.focus();
  select.open();
}

interface ItemCarrinho {
  produto: Produto;
  quantidade: number;
}

interface DadosConfirmacao {
  cliente: Cliente;
  itens: ItemCarrinho[];
  total: number;
}

// ── Diálogo de confirmação da venda ───────────────────────────────────────────
@Component({
  selector: 'app-venda-confirmacao-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatFormFieldModule,
    MatSelectModule,
    MatInputModule,
    MatButtonModule,
    MatTableModule,
    MatIcon,
    MatDialogModule,
    ValorMonetarioDirective
],
  templateUrl: './venda-confirmacao-dialog.html',
  styleUrl: './vendas.css',
})
export class VendaConfirmacaoDialog implements OnInit {
  colunas = ['produto', 'quantidade', 'subtotal', 'acoes'];
  formaPagamento = '';
  valorPago: number;
  @ViewChild('selectFormaPagamento') selectFormaPagamento?: MatSelect;

  formas = [
    { valor: 'DINHEIRO', label: 'Dinheiro' },
    { valor: 'PIX', label: 'PIX' },
    { valor: 'CARTAO_CREDITO', label: 'Cartão de Crédito' },
    { valor: 'CARTAO_DEBITO', label: 'Cartão de Débito' },
    { valor: 'VOUCHER', label: 'Voucher' },
    { valor: 'PENDENTE', label: 'Deixar Pendente' },
  ];

  constructor(
    private dialogRef: MatDialogRef<VendaConfirmacaoDialog>,
    @Inject(MAT_DIALOG_DATA) public data: DadosConfirmacao
  ) {
    this.valorPago = this.calcularValorNoDialogo();
  }
  ngOnInit() {
    this.atualizarValores();
  }
  
  atualizarValores() {
    const novoTotal = this.calcularValorNoDialogo();
    this.data.total = novoTotal;
    this.valorPago = novoTotal;
  }
  calcularValorNoDialogo(): number {
    return this.data.itens.reduce((acc, i) => acc + i.produto.preco * (i.quantidade || 0), 0);
  }

  confirmar() {
    const vPago = this.formaPagamento === 'PENDENTE' ? 0 : this.valorPago;
    this.dialogRef.close({ formaPagamento: this.formaPagamento, valorPago: vPago });
  }

  cancelar() { this.dialogRef.close(null); }

  remover(produtoId: number) {

    this.data.itens = this.data.itens.filter(i => i.produto.id !== produtoId);

    if (this.data.itens.length === 0) {
      this.dialogRef.close(null);
    }

    this.atualizarValores();
  }

  onQuantidadeChange() {
    this.atualizarValores();
  }

  /** Atalho do carrinho: Alt+F = Forma de pagamento */
  @HostListener('document:keydown', ['$event'])
  aoTeclar(event: KeyboardEvent) {
    if (!ehAtalhoAlt(event, 'F')) return;
    event.preventDefault();
    abrirLista(this.selectFormaPagamento);
  }
}

// ── Página de vendas ───────────────────────────────────────────────────────────
@Component({
  selector: 'app-vendas',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatSelectModule,
    MatFormFieldModule,
    MatInputModule,
    MatAutocompleteModule,
    MatDialogModule,
    Footer
  ],
  templateUrl: './vendas.html',
  styleUrl: './vendas.css',
})
export class Vendas implements OnInit, AfterViewInit {
  formatarTelefone = formatarTelefone;
  produtos: Produto[] = [];
  grupos: GrupoCategoria[] = [];
  grupoSelecionado: GrupoCategoria | null = null;
  buscaProduto = '';
  clientes: Cliente[] = [];
  filteredClientes: Cliente[] = [];
  carrinho: ItemCarrinho[] = [];
  clienteSelecionado: Cliente | null = null;
  clienteSearchText = '';
  @ViewChild('campoCliente') campoCliente?: ElementRef<HTMLInputElement>;
  @ViewChild('selectCategoria') selectCategoria?: MatSelect;
  @ViewChild('campoBusca') campoBusca?: ElementRef<HTMLInputElement>;
  carregando = true;

  colunasCarrinho = ['produto', 'preco', 'quantidade', 'subtotal', 'acoes'];

  constructor(
    public produtoService: ProdutoService,
    private vendaService: VendaService,
    private clienteService: ClienteService,
    private auth: AuthService,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private cdr: ChangeDetectorRef,
    private router: Router
  ) { }

  ngOnInit(): void {
    this.carregarProdutos();
    this.clienteService.listar().subscribe({
      next: res => {
        this.clientes = res;
        this.filteredClientes = res;
      },
      error: () => this.snackBar.open('Erro ao carregar clientes.', 'Fechar', { duration: 3000 })
    });
  }

   ngAfterViewInit(): void {
    this.focarCliente();
  }

  private focarCliente() {
    setTimeout(() => this.campoCliente?.nativeElement.focus());
  }

  /**
   * Atalhos da tela: Alt+C = Categoria, Alt+B = Buscar produto, Alt+V = Ver carrinho.
   * Com um diálogo aberto (ex.: o carrinho) não valem; o carrinho tem os atalhos dele.
   */
  @HostListener('document:keydown', ['$event'])
  aoTeclar(event: KeyboardEvent) {
    if (this.dialog.openDialogs.length > 0) return;
    if (ehAtalhoAlt(event, 'C')) {
      event.preventDefault();
      abrirLista(this.selectCategoria);
    } else if (ehAtalhoAlt(event, 'B')) {
      event.preventDefault();
      this.campoBusca?.nativeElement.focus();
      this.campoBusca?.nativeElement.select();
    } else if (ehAtalhoAlt(event, 'V')) {
      event.preventDefault();
      this.abrirCarrinho();
    }
  }

  /** "Todas": uma seção por categoria; categoria escolhida no filtro: só a seção dela. A busca filtra pelo nome */
  secoesVisiveis(): GrupoCategoria[] {
    return buscarNasSecoes(secoesDoFiltro(this.grupos, this.grupoSelecionado), this.buscaProduto);
  }

  limparBusca() {
    this.buscaProduto = '';
    this.campoBusca?.nativeElement.focus();
  }

  /** Esc no campo de busca com texto: só limpa a busca (preventDefault impede o Esc global de sair da tela) */
  aoTeclarEscBusca(event: Event) {
    if (!this.buscaProduto) return;
    event.preventDefault();
    this.limparBusca();
  }

  filtrarClientes(valor: string) {
    const filtro = normalizarTexto(valor);
    this.filteredClientes = this.clientes.filter(c =>
      normalizarTexto(c.pessoa.nome).includes(filtro)
    );
    // Editou o nome depois de escolher: o cliente deixa de valer e os produtos voltam a ficar bloqueados
    if (this.clienteSelecionado && valor !== this.clienteSelecionado.pessoa.nome) this.clienteSelecionado = null;
  }

  onClienteSelecionado(event: MatAutocompleteSelectedEvent) {
    this.clienteSelecionado = this.clientes.find(c => c.pessoa.nome === event.option.value) ?? null;
  }

  /** Produtos só ficam disponíveis com um cliente escolhido e se ainda houver estoque */
  podeAdicionar(produto: Produto): boolean {
    return !!this.clienteSelecionado && this.getEstoqueDisponivel(produto) > 0;
  }

  adicionar(produto: Produto) {
    if (!this.podeAdicionar(produto)) return;
    const item = this.carrinho.find(i => i.produto.id === produto.id);
    if (item) {
      item.quantidade++;
    } else {
      this.carrinho = [...this.carrinho, { produto, quantidade: 1 }];
    }
    this.snackBar.open('"' + produto.nome + '" adicionado ao carrinho.', 'Fechar', { duration: 3000 });
  }

  total(): number {
    return this.carrinho.reduce((acc, i) => acc + i.produto.preco * i.quantidade, 0);
  }

  abrirCarrinho() {
    if (!this.clienteSelecionado) {
      this.snackBar.open('Selecione um cliente para continuar.', 'Fechar', { duration: 3000 });
      return;
    }
    if (this.carrinho.length === 0) {
      this.snackBar.open('Adicione pelo menos um produto ao carrinho.', 'Fechar', { duration: 3000 });
      return;
    }

    const usuario = this.auth.getUsuarioLogado();
    if (!this.clienteSelecionado.id || !usuario?.id) {
      this.snackBar.open('Erro ao processar cliente ou usuário.', 'Fechar', { duration: 3000 });
      return;
    }

    const ref = this.dialog.open(VendaConfirmacaoDialog, {
      width: '580px',
      data: {
        cliente: this.clienteSelecionado,
        itens: this.carrinho,
      }
    });

    ref.afterClosed().subscribe((resultado: { formaPagamento: string; valorPago: number } | null) => {
      this.carrinho = [...ref.componentInstance.data.itens];
      this.cdr.detectChanges();
      if (!resultado) return;

      const venda = {
        clienteId: this.clienteSelecionado!.id!,
        produtos: this.carrinho.map(i => ({
          produtoId: i.produto.id!,
          quantidade: i.quantidade
        })),
        formaPagamento: resultado.formaPagamento,
        valorPago: resultado.valorPago,
      };

      this.vendaService.realizarVenda(venda).subscribe({
        next: () => {
          const totalFormatado = this.total().toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          this.snackBar.open(
            `Venda registrada para ${this.clienteSelecionado?.pessoa?.nome}! 
            Total: ${totalFormatado}`, 'Fechar', { duration: 5000 }
          );
          this.novaVenda();
        },
        error: (err) => {
          const mensagem = typeof err?.error === 'string' && err.error ? err.error : 'Erro ao registrar venda.';
          this.snackBar.open(mensagem, 'Fechar', { duration: 5000 });
          this.carregarProdutos();
        }
      });
    });
  }
  novaVenda() {
    this.carrinho = [];
    this.clienteSelecionado = null;
    this.clienteSearchText = '';
    this.filteredClientes = this.clientes;
    this.buscaProduto = '';
    this.carregarProdutos();
    this.focarCliente();
  }
  carregarProdutos() {
    const categoriaAtual = this.grupoSelecionado?.nome;
    this.produtoService.listar().subscribe({
      next: produtos => {
        this.produtos = produtos;
        this.grupos = agruparPorCategoria(produtos);
        this.grupoSelecionado = this.grupos.find(g => g.nome === categoriaAtual) ?? this.grupos[0];
        this.carregando = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.snackBar.open('Erro ao carregar produtos.', 'Fechar', { duration: 4000 });
        this.carregando = false;
        this.cdr.detectChanges();
      }
    });
  }

  /** Atalho Esc (App): não sai da tela com itens no carrinho, para não perder a venda */
  podeVoltarComEsc(): boolean {
    if (this.carrinho.length === 0)
      return true;
    this.voltar();
    return false;
  }

  quantidadeTotalNoCarrinho(): number {
    return this.carrinho.reduce((acc, item) => acc + item.quantidade, 0);
  }
  
  getEstoqueDisponivel(produto: Produto): number {
    const itemNoCarrinho = this.carrinho.find(i => i.produto.id === produto.id);
    const quantidadeNoCarrinho = itemNoCarrinho ? itemNoCarrinho.quantidade : 0;
    return produto.estoque - quantidadeNoCarrinho;
  }

  voltar() {
    if (this.carrinho.length === 0) {
      this.router.navigate(['/home']);
      return;
    }
    const ref = this.dialog.open(ConfirmDialog, {
      width: '420px',
      data: {
        titulo: 'Sair sem finalizar?',
        mensagem: 'Existem produtos no carrinho. Tem certeza que deseja <strong>sair sem finalizar a venda?</strong>',
      }
    });
    ref.afterClosed().subscribe(sair => {
      if (sair) {
        this.router.navigate(['/home']);
      }
    });
  }
}
