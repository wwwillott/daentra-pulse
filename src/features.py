"""Causal trailing-window search, spectral, calendar and weather features."""
import numpy as np
import pandas as pd

FEATURE_COLUMNS = [
    'dental_velocity', 'medical_velocity', 'dental_acceleration', 'medical_acceleration',
    'fft_residual', 'weekly_harmonic_power', 'dow_sin', 'dow_cos',
    'is_q4_deductible_rush', 'weather_shock_index',
]


def compute_fft_features(series, window=30, k=3):
    values = np.asarray(series, dtype=float)
    rows = []
    for end in range(len(values)):
        segment = values[max(0, end-window+1):end+1]
        n = len(segment)
        if n < 3:
            rows.append((segment[-1], 0., 0., 0.))
            continue
        x = np.arange(n)
        trend = np.polyval(np.polyfit(x, segment, 1), x)
        spectrum = np.fft.rfft(segment-trend)
        power = np.abs(spectrum)**2
        power[0] = 0
        frequencies = np.fft.rfftfreq(n)
        keep = np.argsort(power[1:])[-min(k, len(power)-1):] + 1
        filtered = np.zeros_like(spectrum)
        filtered[keep] = spectrum[keep]
        baseline = float((np.fft.irfft(filtered, n=n)+trend)[-1])
        total = power.sum()
        weekly_bin = np.argmin(np.abs(frequencies-1/7))
        dominant_bin = int(np.argmax(power))
        period = 1/frequencies[dominant_bin] if total > 1e-12 and dominant_bin else 0.
        weekly = power[weekly_bin]/total if total > 1e-12 else 0.
        rows.append((baseline, segment[-1]-baseline, weekly, period))
    return pd.DataFrame(rows, index=series.index if hasattr(series, 'index') else None,
                        columns=['fft_expected_baseline','fft_residual','weekly_harmonic_power','dominant_period_days'])


def build_features(df):
    result = df.copy()
    if not isinstance(result.index, pd.DatetimeIndex):
        result.index = pd.to_datetime(result.pop('date'))
    if not result.index.is_monotonic_increasing or result.index.has_duplicates:
        raise ValueError('Daily observations must be ordered with unique dates')
    for cluster in ('dental', 'medical'):
        interest = pd.to_numeric(result[f'{cluster}_interest'], errors='coerce').ffill().fillna(0)
        if not np.isfinite(interest).all():
            raise ValueError('Interest values must be finite')
        result[f'{cluster}_interest'] = interest
        velocity = interest.rolling(7, min_periods=1).mean()/(interest.rolling(30, min_periods=1).mean()+1e-5)
        result[f'{cluster}_velocity'] = velocity
        result[f'{cluster}_acceleration'] = velocity.diff(3).fillna(0)
    result['raw_interest'] = (result.dental_interest + result.medical_interest)/2
    fft = compute_fft_features(result.raw_interest)
    result[fft.columns] = fft
    dow = result.index.dayofweek
    result['dow_sin'] = np.sin(2*np.pi*dow/7)
    result['dow_cos'] = np.cos(2*np.pi*dow/7)
    result['is_q4_deductible_rush'] = result.index.month.isin([11,12]).astype(float)
    if result.attrs.get('scenario') == 'q4':
        result.loc[result.index[-14:], 'is_q4_deductible_rush'] = 1.
    shock = pd.to_numeric(result.get('weather_shock_index', pd.Series(0., index=result.index)), errors='coerce').fillna(0).clip(0,1)
    result['weather_shock_index'] = (shock + .65*shock.shift(2, fill_value=0)).clip(0,1)
    return result


def apply_scenario(df, scenario):
    if scenario not in {'baseline','inversion','q4','storm'}:
        raise ValueError('Unknown scenario')
    result = df.copy()
    recent = result.index[-14:]
    ramp = np.linspace(0,1,len(recent))
    if scenario == 'inversion':
        result.loc[recent,'medical_interest'] = (result.loc[recent,'medical_interest'] + 35*ramp).clip(upper=100)
        result.loc[recent,'weather_shock_index'] = .7*ramp
    elif scenario == 'q4':
        result.loc[recent,'dental_interest'] = (result.loc[recent,'dental_interest'] + 30*ramp).clip(upper=100)
    elif scenario == 'storm' and len(result) >= 5:
        affected = result.index[-5:]
        result.loc[affected,'weather_shock_index'] = [1,.8,.2,0,0]
        for cluster in ('dental_interest','medical_interest'):
            result.loc[affected,cluster] = (result.loc[affected,cluster] * [.6,.65,1.15,1.4,1.45]).clip(upper=100)
    result.attrs['scenario'] = scenario
    return result
