import { mount } from "./axiu";
import { store } from "./store";

type Row = Readonly<(typeof store.data)[number]>;

function Button({ id, text, onclick }: { id: string; text: string; onclick: () => void }) {
  return (
    <div class="col-sm-6 smallpad">
      <button type="button" class="btn btn-primary btn-block" id={id} onclick={onclick}>
        {text}
      </button>
    </div>
  );
}

function App() {
  return (
    <div id="main">
      <div class="container">
        <div class="jumbotron" ax-keep>
          <div class="row">
            <div class="col-md-6">
              <h1>Axiu-"keyed"</h1>
            </div>
            <div class="col-md-6">
              <div class="row">
                <Button id="run" text="Create 1,000 rows" onclick={() => store.run()} />
                <Button id="runlots" text="Create 10,000 rows" onclick={() => store.runLots()} />
                <Button id="add" text="Append 1,000 rows" onclick={() => store.add()} />
                <Button id="update" text="Update every 10th row" onclick={() => store.update()} />
                <Button id="clear" text="Clear" onclick={() => store.clear()} />
                <Button id="swaprows" text="Swap Rows" onclick={() => store.swapRows()} />
              </div>
            </div>
          </div>
        </div>
        <table class="table table-hover table-striped test-data">
          <tbody id="tbody" ax-for={store.data}>
            {(row: Row) => {
              const className = row.id === store.selected ? "danger" : "";
              return (
                <tr ax-keep={`${row.label}${className}`} key={row.id} class={className}>
                  <td ax-keep={row.id} class="col-md-1">
                    {row.id}
                  </td>
                  <td ax-keep={row.label} class="col-md-4" onclick={() => store.select(row.id)}>
                    <a>{row.label}</a>
                  </td>
                  <td ax-keep={row.id} class="col-md-1" onclick={() => store.delete(row.id)}>
                    <a ax-keep>
                      <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
                    </a>
                  </td>
                  <td ax-keep class="col-md-6"></td>
                </tr>
              );
            }}
          </tbody>
        </table>
        <span ax-keep class="preloadicon glyphicon glyphicon-remove" aria-hidden="true"></span>
      </div>
    </div>
  );
}

mount("body", App);
