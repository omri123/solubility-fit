import { render } from 'preact';
import { App } from './ui/App';
import { countPageView } from './counter';
import './style.css';

render(<App />, document.getElementById('app')!);
countPageView();

// A closed table would be missing from the printed report.
addEventListener('beforeprint', () => document.querySelectorAll<HTMLDetailsElement>('.table details').forEach((d) => (d.open = true)));
