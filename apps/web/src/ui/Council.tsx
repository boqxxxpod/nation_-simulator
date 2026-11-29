import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CircleAlert,
  Clock3,
  Coins,
  FileCheck2,
  HandCoins,
  Landmark,
  Scale,
  ScrollText,
  Ship,
  TrendingUp,
} from 'lucide-react';
import {
  METRICS,
  reviewQuarter,
  type ForecastPoint,
  type Proposal,
  type QuarterReview,
} from '../../../../packages/advisor-core/src/index';
import type { MetricKey } from '../../../../packages/domain/src/index';
import type { useGame } from '../game/useGame';
import './Council.css';

type PageProps = { game: ReturnType<typeof useGame>; onOverview: () => void };

const metrics: MetricKey[] = ['gdp', 'inflation', 'unemployment', 'debt', 'fx', 'reserves', 'trust'];
const policyIcon = { rate: Landmark, investment: Building2, tax: HandCoins, tariff: Ship, fx: Coins };
const numberFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });

function quarter(month: number) {
  return `${Math.floor(month / 12) + 1}年目・第${Math.floor((month % 12) / 3) + 1}四半期`;
}

function signed(value: number) {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? '±0' : `${rounded > 0 ? '+' : '−'}${numberFormat.format(Math.abs(rounded))}`;
}

function deltaText(key: MetricKey, value: number) {
  const unit = METRICS[key].unit;
  return signed(value) + (unit === '%' || unit === '指数' ? 'pt' : unit);
}

function ProposalCard({
  proposal,
  selected,
  busy,
  toggle,
}: {
  proposal: Proposal;
  selected: boolean;
  busy: boolean;
  toggle: () => void;
}) {
  const Icon = policyIcon[proposal.action.kind];
  return (
    <label className={`mn-proposal${selected ? ' is-selected' : ''}`}>
      <span className="mn-proposal-top">
        <span className="mn-proposal-author">
          <span className={`mn-proposal-icon mn-kind-${proposal.action.kind}`}>
            <Icon size={18} strokeWidth={1.65} />
          </span>
          <span>
            <span className="mn-portfolio">{proposal.portfolio}</span>
            <span className="mn-minister">{proposal.minister}</span>
          </span>
        </span>
        <span className="mn-choice">
          <input
            type="checkbox"
            checked={selected}
            disabled={busy}
            onChange={toggle}
            aria-label={`${proposal.title}を採用候補にする`}
          />
          <span aria-hidden="true">{selected && <Check size={15} strokeWidth={3} />}</span>
        </span>
      </span>
      <strong className="mn-proposal-title">{proposal.title}</strong>
      <span className="mn-proposal-intent">{proposal.summary}</span>
      <span className="mn-policy-impacts">
        <span>
          <b>ねらい</b>
          {proposal.benefit}
        </span>
        <span>
          <b>代償</b>
          {proposal.tradeoff}
        </span>
      </span>
      <span className="mn-policy-terms">
        <span>
          <Clock3 size={13} />
          {proposal.lag}
        </span>
        <span>政治資本 {numberFormat.format(proposal.cost)}</span>
      </span>
    </label>
  );
}

function ChangeReview({ review }: { review: QuarterReview }) {
  return (
    <div className="mn-review-body">
      <h3>採決時のねらい</h3>
      <ul>
        {review.aims.map((aim, i) => (
          <li key={i}>{aim}</li>
        ))}
      </ul>
      <h3>主な変化と要因</h3>
      <div className="mn-review-changes">
        {review.changes.map((change) => (
          <div key={change.metric}>
            <div>
              <strong>{change.label}</strong>
              <span>{deltaText(change.metric, change.delta)}</span>
            </div>
            <p>{change.reason}</p>
          </div>
        ))}
      </div>
      {review.pending.length > 0 && (
        <>
          <h3>これから現れる効果</h3>
          <ul>
            {review.pending.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Forecast({ points }: { points: readonly ForecastPoint[] }) {
  const [months, setMonths] = useState<3 | 6 | 12>(3);
  const point = points.find((item) => item.months === months);
  return (
    <div className="mn-forecast">
      <div className="mn-forecast-heading">
        <TrendingUp size={18} />
        <h3>政策の見通し</h3>
      </div>
      <div className="mn-forecast-times" role="group" aria-label="予測期間">
        {([3, 6, 12] as const).map((h) => (
          <button key={h} aria-pressed={h === months} onClick={() => setMonths(h)}>
            {h}か月後
          </button>
        ))}
      </div>
      {point ? (
        <table aria-label={`${months}か月後の政策予測`}>
          <thead>
            <tr>
              <th scope="col">指標</th>
              <th scope="col">現状維持</th>
              <th scope="col">選択案</th>
              <th scope="col">差</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((key) => (
              <tr key={key}>
                <th scope="row">
                  {METRICS[key].label}
                  <small>{METRICS[key].unit}</small>
                </th>
                <td>{numberFormat.format(point.baseline[key])}</td>
                <td>{numberFormat.format(point.projected[key])}</td>
                <td>{signed(point.projected[key] - point.baseline[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>採決できる組み合わせを選ぶと見通しが表示されます。</p>
      )}
    </div>
  );
}

function OverviewButton({ onOverview }: Pick<PageProps, 'onOverview'>) {
  return (
    <button type="button" className="mn-back" onClick={onOverview}>
      <ArrowLeft size={15} /> 国家概況に戻る
    </button>
  );
}

export function Council({ game, onOverview }: PageProps) {
  const session = game.session;
  if (!session) return null;
  if (session.phase === 'completed') return <Results game={game} onOverview={onOverview} />;
  const isCouncil = session.phase === 'council';
  const selected = game.proposals.filter((p) => game.selectedIds.includes(p.id));
  return (
    <section className="mn-page" aria-labelledby="mn-council-title">
      <header className="mn-page-heading">
        <div>
          <p>{quarter(Math.min(session.game.month, 47))}</p>
          <h1 id="mn-council-title">政策会議</h1>
        </div>
        <span className="mn-heading-symbol" aria-hidden="true">
          <Landmark />
        </span>
      </header>
      {!isCouncil ? (
        <div className="mn-paper mn-session-note">
          <FileCheck2 size={32} strokeWidth={1.5} />
          <h2>{session.phase === 'running' ? '今期の採決は完了しました' : '臨時の対応が必要です'}</h2>
          <p>
            {session.phase === 'running'
              ? '次の四半期に閣僚が新たな政策案を提出します。'
              : '国家概況で状況を確認し、対応を決めてください。'}
          </p>
          {session.phase === 'running' && (
            <button
              type="button"
              className="mn-primary"
              disabled={game.busy}
              onClick={() => game.fastForward()}
            >
              次の政策会議まで進める <ArrowRight size={16} />
            </button>
          )}
          <OverviewButton onOverview={onOverview} />
        </div>
      ) : (
        <>
          {game.latestReview && (
            <details className="mn-quarter-recap" key={session.game.month} open>
              <summary>
                <BookOpen size={18} />
                <span>前回の採決を振り返る</span>
              </summary>
              <ChangeReview review={game.latestReview} />
            </details>
          )}
          <div className="mn-council-grid">
            <div>
              <header className="mn-section-head">
                <h2>閣僚の提案</h2>
                <span>{game.proposals.length}案</span>
              </header>
              <p className="mn-intro">今期に採用する政策を最大3案まで選んでください。見送りも選べます。</p>
              <div className="mn-proposals">
                {game.proposals.map((proposal) => (
                  <ProposalCard
                    key={proposal.id}
                    proposal={proposal}
                    selected={game.selectedIds.includes(proposal.id)}
                    busy={game.busy}
                    toggle={() => game.toggleProposal(proposal.id)}
                  />
                ))}
              </div>
            </div>
            <aside className="mn-ballot mn-paper" aria-label="採決と政策予測">
              <div className="mn-ballot-head">
                <Scale size={22} strokeWidth={1.5} />
                <h2>今期の採決</h2>
                <strong aria-live="polite">
                  {selected.length}
                  <small> / 3</small>
                </strong>
              </div>
              <div className="mn-ballot-inner">
                <div className="mn-selected-heading">
                  <strong>採用候補</strong>
                  {selected.length > 0 && (
                    <button
                      type="button"
                      className="mn-clear"
                      disabled={game.busy}
                      onClick={game.clearSelection}
                    >
                      選択を解除
                    </button>
                  )}
                </div>
                {selected.length > 0 ? (
                  <ul className="mn-selected">
                    {selected.map((p) => (
                      <li key={p.id}>
                        <Check size={14} />
                        {p.title}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mn-muted">現状維持（新規政策なし）</p>
                )}
                <div className="mn-capital">
                  <span>必要な政治資本</span>
                  <strong>
                    {numberFormat.format(selected.reduce((n, p) => n + p.cost, 0))}{' '}
                    <small>/ 保有 {numberFormat.format(session.game.politicalCapital)}</small>
                  </strong>
                </div>
                {game.validation && (
                  <p className="mn-validation" role="alert">
                    <CircleAlert size={16} />
                    {game.validation}
                  </p>
                )}
                <button
                  type="button"
                  className="mn-primary mn-vote"
                  onClick={() => game.ratify()}
                  disabled={!!game.validation || game.busy}
                >
                  {selected.length ? `${selected.length}案を採決する` : '今期は見送る'}{' '}
                  <ArrowRight size={16} />
                </button>
                <Forecast points={game.preview} />
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

export function Records({ game, onOverview }: PageProps) {
  const session = game.session;
  if (!session) return null;
  return (
    <section className="mn-page" aria-labelledby="mn-records-title">
      <header className="mn-page-heading">
        <div>
          <p>アステリア共和国</p>
          <h1 id="mn-records-title">政務記録</h1>
        </div>
        <span className="mn-heading-symbol">
          <ScrollText />
        </span>
      </header>
      {session.decisions.length === 0 ? (
        <div className="mn-paper mn-session-note">
          <ScrollText size={32} strokeWidth={1.5} />
          <h2>最初の政策会議を迎えました</h2>
          <p>採決すると、選んだ政策とその後の変化がここに記録されます。</p>
          <OverviewButton onOverview={onOverview} />
        </div>
      ) : (
        <div className="mn-ledger">
          {session.decisions
            .map((decision) => {
              const endMonth = decision.month + 3;
              const end = session.history.find((row) => row.state.month === endMonth);
              const review =
                end &&
                reviewQuarter(
                  decision.before,
                  end.state,
                  decision.proposals,
                  session.history
                    .filter((row) => row.state.month > decision.month && row.state.month <= endMonth)
                    .flatMap((row) => row.causes),
                );
              return (
                <details className="mn-record mn-paper" key={decision.month}>
                  <summary>
                    <span className="mn-record-icon">
                      <FileCheck2 size={21} />
                    </span>
                    <span>
                      <small>{quarter(decision.month)}</small>
                      <strong>{decision.proposals.map((p) => p.title).join('・') || '現状維持'}</strong>
                    </span>
                    <span className="mn-record-count">{decision.proposals.length}案</span>
                  </summary>
                  {review ? (
                    <ChangeReview review={review} />
                  ) : (
                    <div className="mn-review-body">
                      <h3>採決時のねらい</h3>
                      <ul>
                        {decision.proposals.length ? (
                          decision.proposals.map((p) => <li key={p.id}>{p.benefit}</li>)
                        ) : (
                          <li>新規の政策を採用せず、既存政策の推移を観察します。</li>
                        )}
                      </ul>
                      <p>次の四半期に実績がまとまります。</p>
                    </div>
                  )}
                </details>
              );
            })
            .reverse()}
        </div>
      )}
    </section>
  );
}

export function Results({ game, onOverview }: PageProps) {
  const evaluation = game.evaluation;
  if (!evaluation)
    return (
      <div className="mn-paper mn-session-note">
        <BookOpen size={28} />
        <h2>任期の評価</h2>
        <p>4年間の任期を終えると、各分野の評価がまとまります。</p>
        <OverviewButton onOverview={onOverview} />
      </div>
    );
  return (
    <section className="mn-page mn-results" aria-labelledby="mn-results-title">
      <header className="mn-page-heading">
        <div>
          <p>アステリア共和国・4年間の総括</p>
          <h1 id="mn-results-title">任期の評価</h1>
        </div>
        <span className="mn-heading-symbol">
          <Landmark />
        </span>
      </header>
      <div className="mn-result-overall">
        <div>
          <span>総合評価</span>
          <h2>{evaluation.title}</h2>
          <p>{evaluation.summary}</p>
        </div>
        <div className="mn-result-score">
          <strong>{evaluation.rank}</strong>
          <span>{numberFormat.format(evaluation.score)} / 100</span>
        </div>
      </div>
      <div className="mn-result-axes">
        {evaluation.axes.map((axis) => (
          <div className="mn-paper mn-axis" key={axis.label}>
            <div>
              <h3>{axis.label}</h3>
              <strong>{axis.verdict}</strong>
            </div>
            <meter min={0} max={100} value={axis.score} aria-label={axis.label} />
            <p>{axis.detail}</p>
          </div>
        ))}
      </div>
      <OverviewButton onOverview={onOverview} />
    </section>
  );
}
